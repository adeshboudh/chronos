import { useState, useEffect, useRef } from "react";
import { useUi } from "../stores/ui";
import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import { useUpsert, useListNodes, useNode, useAttachFile } from "../api/hooks";
import { NodeGlyph } from "./NodeGlyph";
import { DatePicker } from "./DatePicker";
import type { Draft, EntityType, ClaimStatus, Relation, Confidence } from "../bindings";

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

// Mirrors Relation::allowed_from (model.rs) — the from-side projection of the
// canonical-direction rule (SD-5.4/5.6). Keeps the picker from offering a
// relation this node's kind can never originate.
const RELATION_FROM: Record<Relation, Kind[]> = {
  causes: ["event"],
  part_of: ["event"],
  involves: ["event"],
  influences: ["event", "concept"],
  supports: ["document"],
  contradicts: ["document"],
  mentions: ["document"],
  responds_to: ["event", "document"],
  concerns: ["claim"],
  related_to: KINDS as unknown as Kind[],
};

const CONFIDENCES: Confidence[] = ["established", "likely", "disputed", "speculative"];
const CONF_COLORS: Record<Confidence, string> = {
  established: "var(--c-supports)",
  likely: "var(--c-involves)",
  disputed: "var(--c-causes)",
  speculative: "var(--ink-3)",
};

const ALL_RELATIONS: { rel: Relation; label: string }[] = [
  { rel: "causes",      label: "causes" },
  { rel: "part_of",     label: "part of" },
  { rel: "influences",  label: "influences" },
  { rel: "supports",    label: "supports" },
  { rel: "contradicts", label: "contradicts" },
  { rel: "mentions",    label: "mentions" },
  { rel: "involves",    label: "involves" },
  { rel: "responds_to", label: "responds to" },
  { rel: "concerns",    label: "concerns" },
  { rel: "related_to",  label: "related to" },
];

// 16 swatches at fixed lightness/chroma, spread across the hue wheel — kept
// distinct from the 5 kind tokens (oklch ~52-64L) so an override is visually
// obvious against the default.
const COLOR_SWATCHES = Array.from({ length: 16 }, (_, i) => {
  const hue = (i * 360) / 16;
  return `oklch(0.62 0.16 ${hue.toFixed(0)})`;
});

const KIND_FILTERS = [
  { value: null,       label: "All" },
  { value: "event",    label: "Event" },
  { value: "document", label: "Document" },
  { value: "entity",   label: "Entity" },
  { value: "concept",  label: "Concept" },
  { value: "claim",    label: "Claim" },
] as const;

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
  const [filePath, setFilePath] = useState("");
  const [attachError, setAttachError] = useState<string | null>(null);
  const attachFile = useAttachFile();
  const [entityType, setEntityType] = useState<EntityType>((editing?.entityType as EntityType) ?? "person");
  const [claimStatus, setClaimStatus] = useState<ClaimStatus>("open");
  const [tags, setTags] = useState("");
  const [body, setBody] = useState("");
  const [entityQuery, setEntityQuery] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [deathDate, setDeathDate] = useState("");
  const [stillAlive, setStillAlive] = useState(false);
  const [conceptDate, setConceptDate] = useState("");
  const [conceptEndDate, setConceptEndDate] = useState("");
  const [claimDate, setClaimDate] = useState("");
  const [links, setLinks] = useState<
    Array<{ to: string; relation: Relation; role: string; confidence: Confidence | null; note: string; sources: string[] }>
  >([]);
  const [linkRelation, setLinkRelation] = useState<Relation>("causes");
  const [linkQuery, setLinkQuery] = useState("");
  const [linkKindFilter, setLinkKindFilter] = useState<string | null>(null);
  const [openMetaIdx, setOpenMetaIdx] = useState<number | null>(null);
  const [sourceQuery, setSourceQuery] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [color, setColor] = useState<string | null>(null);

  // Keep the relation picker's default selection valid for the current kind
  // (e.g. switching from event to document shouldn't leave "causes" selected).
  useEffect(() => {
    if (!RELATION_FROM[linkRelation].includes(kind)) {
      const fallback = ALL_RELATIONS.find(({ rel }) => RELATION_FROM[rel].includes(kind));
      if (fallback) setLinkRelation(fallback.rel);
    }
  }, [kind, linkRelation]);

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
    setColor((fm.color as string | undefined) ?? null);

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
      setFilePath((fm.file_path as string) ?? "");
    }
    if (existingNode.kind === "entity") {
      setEntityType((fm.type as EntityType) ?? "person");
      setBirthDate((fm.birth_date_raw as string) ?? "");
      const dd = (fm.death_date_raw as string) ?? "";
      setDeathDate(dd);
      setStillAlive(!dd);
    }
    if (existingNode.kind === "concept") {
      setConceptDate((fm.date as string) ?? "");
      setConceptEndDate((fm.end_date as string) ?? "");
    }
    if (existingNode.kind === "claim") {
      setClaimStatus((fm.status as ClaimStatus) ?? "open");
      setClaimDate((fm.date as string) ?? "");
    }

    setLinks(
      existingNode.outbound.map((l) => ({
        to: l.other_id,
        relation: l.relation as Relation,
        role: l.role ?? "",
        confidence: (l.confidence as Confidence | null) ?? null,
        note: l.note ?? "",
        sources: l.sources,
      }))
    );
  }, [existingNode]);

  const { data: listData } = useListNodes(undefined);
  const linkedIds = new Set(links.map((l) => l.to));
  const hasLinkQuery = linkQuery.trim().length > 0;
  const suggestions = (hasLinkQuery || linkKindFilter)
    ? (listData?.items ?? [])
        .filter((n) => !linkedIds.has(n.id))
        .filter((n) => !linkKindFilter || n.kind === linkKindFilter)
        .filter((n) => !hasLinkQuery ||
          n.title.toLowerCase().includes(linkQuery.toLowerCase()) ||
          n.id.toLowerCase().includes(linkQuery.toLowerCase()))
        .slice(0, hasLinkQuery ? 10 : 30)
    : [];

  const { data: entityData } = useListNodes("entity");
  // Entities are just involves links — one mechanism, not a separate field.
  const entityIdList = links.filter((l) => l.relation === "involves").map((l) => l.to);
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
    const wireLinks = links.map((l) => ({
      to: l.to,
      relation: l.relation,
      role: l.relation === "involves" && l.role.trim() ? l.role.trim() : null,
      confidence: l.relation === "involves" ? null : l.confidence,
      note: l.relation === "involves" ? null : (l.note.trim() || null),
      sources: l.relation === "involves" ? [] : l.sources,
    }));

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
        tags: tagArr,
        links: wireLinks,
        body,
        color,
      };
    } else if (kind === "document") {
      draft = {
        kind: "document",
        id: editing?.editingId ?? null,
        title,
        url: url || null,
        file_path: filePath.trim() || null,
        published_date: dateRaw.trim() || null,
        tags: tagArr,
        links: wireLinks,
        body,
        color,
      };
    } else if (kind === "entity") {
      draft = {
        kind: "entity",
        id: editing?.editingId ?? null,
        name: title,
        entity_type: entityType,
        birth_date: birthDate.trim() || null,
        death_date: stillAlive ? null : (deathDate.trim() || null),
        tags: tagArr,
        links: wireLinks,
        body,
        color,
      };
    } else if (kind === "concept") {
      draft = {
        kind: "concept",
        id: editing?.editingId ?? null,
        name: title,
        date: conceptDate.trim() || null,
        end_date: conceptEndDate.trim() || null,
        tags: tagArr,
        links: wireLinks,
        body,
        color,
      };
    } else {
      draft = {
        kind: "claim",
        id: editing?.editingId ?? null,
        statement: title,
        status: claimStatus,
        date: claimDate.trim() || null,
        tags: tagArr,
        links: wireLinks,
        body,
        color,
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
          width: 860,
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
          {/* Kind badge — locked in both create and edit flows */}
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <NodeGlyph kind={kind} size={11} />
            <span style={{ fontSize: 13, fontWeight: 600, color: `var(--c-${kind})` }}>
              {KIND_LABELS[kind]}
            </span>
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
                  · who this event belongs to (adds an "involves" link below)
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
                        onClick={() => setLinks((prev) => prev.filter((l) => !(l.relation === "involves" && l.to === id)))}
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
                        onClick={() => { setLinks((prev) => [...prev, { to: n.id, relation: "involves", role: "", confidence: null, note: "", sources: [] }]); setEntityQuery(""); }}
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

          {/* Attached file — document only */}
          {kind === "document" && (
            <div>
              <label style={labelStyle}>
                Attached file{" "}
                <span style={{ textTransform: "none", letterSpacing: 0, color: "var(--ink-3)", fontWeight: 400 }}>
                  · vault-relative path under assets/
                </span>
              </label>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  value={filePath}
                  onChange={(e) => setFilePath(e.target.value)}
                  placeholder="assets/example.pdf"
                  style={{ ...inputStyle, flex: 1 }}
                />
                <button
                  type="button"
                  disabled={!editing?.editingId || attachFile.isPending}
                  title={!editing?.editingId ? "Save the document first, then attach a file" : undefined}
                  onClick={async () => {
                    setAttachError(null);
                    const selected = await openFileDialog({ directory: false, multiple: false, title: "Choose a file to attach" });
                    if (!selected) return;
                    const src = typeof selected === "string" ? selected : (selected as string[])[0];
                    attachFile.mutate(
                      { nodeId: editing!.editingId!, srcPath: src },
                      {
                        onSuccess: (detail) => {
                          const rel = (detail.frontmatter as Record<string, unknown>).file_path as string | undefined;
                          if (rel) setFilePath(rel);
                        },
                        onError: (err) => {
                          const msg = typeof err === "object" && err !== null && "message" in err
                            ? String((err as { message: string }).message)
                            : "Attach failed.";
                          setAttachError(msg);
                        },
                      },
                    );
                  }}
                  style={{
                    flexShrink: 0, height: 40, padding: "0 16px", borderRadius: 9,
                    border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)",
                    fontWeight: 600, fontSize: 13, cursor: !editing?.editingId ? "not-allowed" : "pointer",
                    opacity: !editing?.editingId ? 0.5 : 1, fontFamily: "inherit",
                  }}
                >
                  {attachFile.isPending ? "Attaching…" : "Attach…"}
                </button>
              </div>
              {attachError && (
                <div style={{ fontSize: 11, color: "var(--c-claim)", marginTop: 6 }}>{attachError}</div>
              )}
            </div>
          )}

          {/* Entity type — locked; set at creation via kind picker sub-step */}
          {kind === "entity" && (
            <div>
              <label style={labelStyle}>Entity type</label>
              <div style={{
                display: "inline-flex", alignItems: "center", height: 34, padding: "0 13px",
                borderRadius: 8, border: "1px solid var(--c-entity)",
                background: "color-mix(in srgb, var(--c-entity) 10%, transparent)",
                color: "var(--c-entity)", fontWeight: 600, fontSize: 13,
              }}>
                {entityType.charAt(0).toUpperCase() + entityType.slice(1)}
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
              <div style={{ flex: 1, opacity: stillAlive ? 0.4 : 1, transition: "opacity 0.15s" }}>
                <label style={{ ...labelStyle, display: "flex", alignItems: "center", gap: 8 }}>
                  <span>Death date</span>
                  <label style={{ display: "flex", alignItems: "center", gap: 5, cursor: "pointer", textTransform: "none", letterSpacing: 0, fontWeight: 500, color: "var(--ink-2)", fontSize: 11 }}>
                    <input
                      type="checkbox"
                      checked={stillAlive}
                      onChange={(e) => { setStillAlive(e.target.checked); if (e.target.checked) setDeathDate(""); }}
                      style={{ width: 13, height: 13, accentColor: "var(--accent)", cursor: "pointer" }}
                    />
                    Still alive
                  </label>
                </label>
                <div style={{ pointerEvents: stillAlive ? "none" : "auto" }}>
                  <DatePicker
                    value={deathDate}
                    onChange={setDeathDate}
                    placeholder="Death date…"
                    inputStyle={inputStyle}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Roles / positions are derived from `involves` links on event nodes
              (see indexer.rs recompute_entity_roles) — edit by linking an event
              to this entity with relation `involves` and a `role`, not here. */}
          {kind === "entity" && (
            <div style={{ fontSize: 12, color: "var(--ink-3)", fontStyle: "italic" }}>
              Roles / positions are derived from linked events (relation: involves, role:
              set). Create or edit the relevant event to change them.
            </div>
          )}

          {/* Concept date range — optional, puts concept era band on timeline */}
          {kind === "concept" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div>
                <label style={labelStyle}>
                  Start date{" "}
                  <span style={{ textTransform: "none", letterSpacing: 0, color: "var(--ink-3)", fontWeight: 400 }}>
                    · places era band on timeline
                  </span>
                </label>
                <DatePicker
                  value={conceptDate}
                  onChange={setConceptDate}
                  placeholder="Era start (optional)…"
                  inputStyle={inputStyle}
                />
              </div>
              <div>
                <label style={labelStyle}>
                  End date{" "}
                  <span style={{ textTransform: "none", letterSpacing: 0, color: "var(--ink-3)", fontWeight: 400 }}>
                    · leave blank if ongoing
                  </span>
                </label>
                <DatePicker
                  value={conceptEndDate}
                  onChange={setConceptEndDate}
                  placeholder="Era end (optional)…"
                  inputStyle={inputStyle}
                />
              </div>
            </div>
          )}

          {/* Claim status + date */}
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
          {kind === "claim" && (
            <div>
              <label style={labelStyle}>
                Date{" "}
                <span style={{ textTransform: "none", letterSpacing: 0, color: "var(--ink-3)", fontWeight: 400 }}>
                  · places claim on timeline
                </span>
              </label>
              <DatePicker
                value={claimDate}
                onChange={setClaimDate}
                placeholder="Date (optional)…"
                inputStyle={inputStyle}
              />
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

          {/* Span/chip color override */}
          <div>
            <label style={labelStyle}>
              Color
              <span style={{ fontSize: 11, letterSpacing: 0, color: "var(--ink-3)", fontWeight: 400 }}>
                · overrides the {kind} default
              </span>
            </label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
              {COLOR_SWATCHES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(color === c ? null : c)}
                  title={c}
                  style={{
                    width: 22, height: 22, borderRadius: "50%", background: c,
                    border: color === c ? "2px solid var(--ink)" : "1px solid var(--line)",
                    boxShadow: color === c ? "0 0 0 2px var(--surface)" : "none",
                    cursor: "pointer", padding: 0,
                  }}
                />
              ))}
              {color && (
                <button
                  type="button"
                  onClick={() => setColor(null)}
                  style={{
                    height: 22, padding: "0 8px", borderRadius: 11, border: "1px solid var(--line)",
                    background: "transparent", color: "var(--ink-3)", fontSize: 11, cursor: "pointer",
                  }}
                >
                  Reset
                </button>
              )}
            </div>
          </div>

          {/* Typed links */}
          <div style={{ borderTop: "1px solid var(--line)", paddingTop: 16 }}>
            <label style={labelStyle}>Typed links</label>

            {/* Added links */}
            {links.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 5, marginBottom: 12 }}>
                {links.map((l, i) => {
                  const target = (listData?.items ?? []).find((n) => n.id === l.to);
                  const metaOpen = openMetaIdx === i;
                  const hasMeta = !!l.confidence || l.note.trim() || l.sources.length > 0;
                  const sourceSuggestions = sourceQuery.trim() && metaOpen
                    ? (listData?.items ?? [])
                        .filter((n) => n.kind === "document" && !l.sources.includes(n.id))
                        .filter((n) =>
                          n.title.toLowerCase().includes(sourceQuery.toLowerCase()) ||
                          n.id.toLowerCase().includes(sourceQuery.toLowerCase()))
                        .slice(0, 6)
                    : [];
                  return (
                    <div key={i} style={{
                      background: "var(--surface-2)", border: "1px solid var(--line)",
                      borderRadius: 8, overflow: "hidden",
                    }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 10px" }}>
                        <span style={{
                          fontFamily: "'JetBrains Mono', monospace", fontSize: 10,
                          fontWeight: 700, color: "var(--accent)", flexShrink: 0,
                        }}>
                          {l.relation.replace("_", " ")}
                        </span>
                        <span style={{ fontSize: 11, color: "var(--ink-3)", flexShrink: 0 }}>→</span>
                        {target && <NodeGlyph kind={target.kind} size={8} />}
                        <span style={{ flex: 1, fontSize: 13, fontWeight: 500 }}>
                          {target?.title ?? l.to}
                        </span>
                        <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 10, color: "var(--ink-3)" }}>
                          {l.to}
                        </span>
                        {l.relation === "involves" && (
                          <input
                            value={l.role}
                            onChange={(e) => {
                              const role = e.target.value;
                              setLinks((prev) => prev.map((p, j) => (j === i ? { ...p, role } : p)));
                            }}
                            placeholder="role…"
                            style={{
                              width: 110, height: 22, padding: "0 7px", flexShrink: 0,
                              border: "1px solid var(--line)", borderRadius: 5,
                              background: "var(--surface)", color: "var(--ink)",
                              fontSize: 11, fontFamily: "inherit", outline: "none",
                            }}
                          />
                        )}
                        {l.relation !== "involves" && (
                          <button
                            onClick={() => { setOpenMetaIdx(metaOpen ? null : i); setSourceQuery(""); }}
                            title="Confidence, note, sources"
                            style={{
                              flexShrink: 0, height: 22, padding: "0 8px", borderRadius: 5,
                              border: `1px solid ${hasMeta ? "var(--accent)" : "var(--line)"}`,
                              background: hasMeta ? "color-mix(in srgb, var(--accent) 10%, transparent)" : "transparent",
                              color: hasMeta ? "var(--accent)" : "var(--ink-3)",
                              fontSize: 10, fontWeight: 600, cursor: "pointer", fontFamily: "inherit",
                            }}
                          >
                            {metaOpen ? "▴" : "▾"} meta
                          </button>
                        )}
                        <button
                          onClick={() => { setLinks((prev) => prev.filter((_, j) => j !== i)); if (openMetaIdx === i) setOpenMetaIdx(null); }}
                          style={{ background: "none", border: "none", color: "var(--ink-3)", cursor: "pointer", fontSize: 13, padding: "0 2px" }}
                        >✕</button>
                      </div>

                      {metaOpen && l.relation !== "involves" && (
                        <div style={{
                          padding: "10px 12px", borderTop: "1px solid var(--line)",
                          display: "flex", flexDirection: "column", gap: 10,
                        }}>
                          <div>
                            <div style={{ fontSize: 10, fontWeight: 600, color: "var(--ink-3)", marginBottom: 5, textTransform: "uppercase", letterSpacing: "0.06em" }}>Confidence</div>
                            <div style={{ display: "flex", gap: 4 }}>
                              {CONFIDENCES.map((c) => {
                                const active = l.confidence === c;
                                return (
                                  <button
                                    key={c}
                                    onClick={() => setLinks((prev) => prev.map((p, j) => (j === i ? { ...p, confidence: active ? null : c } : p)))}
                                    style={{
                                      height: 24, padding: "0 9px", borderRadius: 6, cursor: "pointer", fontFamily: "inherit",
                                      fontSize: 11, fontWeight: active ? 700 : 500,
                                      border: `1px solid ${active ? CONF_COLORS[c] : "var(--line)"}`,
                                      background: active ? `${CONF_COLORS[c]}22` : "var(--surface)",
                                      color: active ? CONF_COLORS[c] : "var(--ink-2)",
                                    }}
                                  >
                                    {c}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                          <div>
                            <div style={{ fontSize: 10, fontWeight: 600, color: "var(--ink-3)", marginBottom: 5, textTransform: "uppercase", letterSpacing: "0.06em" }}>Note</div>
                            <input
                              value={l.note}
                              onChange={(e) => {
                                const note = e.target.value;
                                setLinks((prev) => prev.map((p, j) => (j === i ? { ...p, note } : p)));
                              }}
                              placeholder="Margin note for this link…"
                              style={{
                                width: "100%", height: 30, padding: "0 9px", boxSizing: "border-box",
                                border: "1px solid var(--line)", borderRadius: 6,
                                background: "var(--surface)", color: "var(--ink)",
                                fontSize: 12, fontFamily: "inherit", outline: "none",
                              }}
                            />
                          </div>
                          <div>
                            <div style={{ fontSize: 10, fontWeight: 600, color: "var(--ink-3)", marginBottom: 5, textTransform: "uppercase", letterSpacing: "0.06em" }}>Sources</div>
                            {l.sources.length > 0 && (
                              <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 6 }}>
                                {l.sources.map((sid) => {
                                  const doc = (listData?.items ?? []).find((n) => n.id === sid);
                                  return (
                                    <span key={sid} style={{
                                      display: "inline-flex", alignItems: "center", gap: 5, height: 22,
                                      padding: "0 5px 0 8px", borderRadius: 6, fontSize: 11, fontWeight: 600,
                                      background: "var(--c-document-bg)", border: "1px solid var(--c-document)", color: "var(--ink)",
                                    }}>
                                      {doc?.title ?? sid}
                                      <button
                                        onClick={() => setLinks((prev) => prev.map((p, j) => (j === i ? { ...p, sources: p.sources.filter((s) => s !== sid) } : p)))}
                                        style={{ width: 14, height: 14, border: "none", borderRadius: 3, cursor: "pointer", background: "transparent", color: "var(--ink-3)", fontSize: 11, lineHeight: 1 }}
                                      >✕</button>
                                    </span>
                                  );
                                })}
                              </div>
                            )}
                            <div style={{ position: "relative" }}>
                              <input
                                value={sourceQuery}
                                onChange={(e) => setSourceQuery(e.target.value)}
                                placeholder="Search documents to cite…"
                                style={{
                                  width: "100%", height: 30, padding: "0 9px", boxSizing: "border-box",
                                  border: "1px solid var(--line)", borderRadius: 6,
                                  background: "var(--surface)", color: "var(--ink)",
                                  fontSize: 12, fontFamily: "inherit", outline: "none",
                                }}
                              />
                              {sourceSuggestions.length > 0 && (
                                <div style={{
                                  position: "absolute", top: 32, left: 0, right: 0, zIndex: 5,
                                  background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 7,
                                  boxShadow: "0 8px 24px var(--shadow)", overflow: "hidden",
                                }}>
                                  {sourceSuggestions.map((n) => (
                                    <div
                                      key={n.id}
                                      onClick={() => {
                                        setLinks((prev) => prev.map((p, j) => (j === i ? { ...p, sources: [...p.sources, n.id] } : p)));
                                        setSourceQuery("");
                                      }}
                                      style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 10px", cursor: "pointer", fontSize: 12, color: "var(--ink)" }}
                                      onMouseEnter={(e) => (e.currentTarget.style.background = "var(--surface-2)")}
                                      onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                                    >
                                      <NodeGlyph kind="document" size={8} />
                                      <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{n.title}</span>
                                      <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 10, color: "var(--ink-3)" }}>{n.id}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Picker */}
            <div style={{ background: "var(--bg)", border: "1px solid var(--line)", borderRadius: 10, overflow: "hidden" }}>
              {/* Relation row */}
              <div style={{ padding: "8px 10px", borderBottom: "1px solid var(--line)", display: "flex", flexWrap: "wrap", gap: 4 }}>
                {ALL_RELATIONS.filter(({ rel }) => RELATION_FROM[rel].includes(kind)).map(({ rel, label }) => (
                  <button key={rel} onClick={() => setLinkRelation(rel)} style={{
                    height: 24, padding: "0 9px", border: `1px solid ${linkRelation === rel ? "var(--accent)" : "var(--line)"}`,
                    borderRadius: 6, cursor: "pointer", fontFamily: "inherit", fontSize: 11, fontWeight: linkRelation === rel ? 700 : 500,
                    background: linkRelation === rel ? "color-mix(in srgb, var(--accent) 12%, transparent)" : "var(--surface)",
                    color: linkRelation === rel ? "var(--accent)" : "var(--ink-2)",
                  }}>
                    {label}
                  </button>
                ))}
              </div>

              {/* Kind filter tabs */}
              <div style={{ display: "flex", borderBottom: "1px solid var(--line)", background: "var(--surface)" }}>
                {KIND_FILTERS.map(({ value, label }) => (
                  <button key={String(value)} onClick={() => setLinkKindFilter(value)} style={{
                    flex: 1, height: 30, border: "none", cursor: "pointer", fontFamily: "inherit",
                    fontSize: 11, fontWeight: linkKindFilter === value ? 700 : 500,
                    background: "transparent",
                    color: linkKindFilter === value ? "var(--accent)" : "var(--ink-3)",
                    borderBottom: `2px solid ${linkKindFilter === value ? "var(--accent)" : "transparent"}`,
                  }}>
                    {label}
                  </button>
                ))}
              </div>

              {/* Search */}
              <div style={{ padding: "8px 10px", borderBottom: suggestions.length > 0 ? "1px solid var(--line)" : "none" }}>
                <input
                  value={linkQuery}
                  onChange={(e) => setLinkQuery(e.target.value)}
                  placeholder="Search by title or id…"
                  style={{
                    width: "100%", height: 32, padding: "0 10px",
                    border: "1px solid var(--line)", borderRadius: 7,
                    background: "var(--surface)", color: "var(--ink)",
                    fontSize: 13, fontFamily: "inherit", outline: "none", boxSizing: "border-box",
                  }}
                />
              </div>

              {/* Results */}
              {suggestions.length > 0 && (
                <div style={{ maxHeight: 220, overflowY: "auto" }}>
                  {suggestions.map((s) => (
                    <div
                      key={s.id}
                      onClick={() => { setLinks((prev) => [...prev, { to: s.id, relation: linkRelation, role: "", confidence: null, note: "", sources: [] }]); setLinkQuery(""); }}
                      style={{ display: "flex", alignItems: "center", gap: 9, padding: "8px 12px", cursor: "pointer" }}
                      onMouseEnter={(e) => (e.currentTarget.style.background = "var(--surface-2)")}
                      onMouseLeave={(e) => (e.currentTarget.style.background = "")}
                    >
                      <NodeGlyph kind={s.kind} size={9} />
                      <span style={{ flex: 1, fontSize: 13, fontWeight: 500 }}>{s.title}</span>
                      <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 10, color: "var(--ink-3)" }}>{s.id}</span>
                      <span style={{
                        fontSize: 10, fontWeight: 600, padding: "1px 6px", borderRadius: 4,
                        background: `color-mix(in srgb, var(--c-${s.kind}) 12%, transparent)`,
                        color: `var(--c-${s.kind})`,
                      }}>{s.kind}</span>
                    </div>
                  ))}
                </div>
              )}
              {suggestions.length === 0 && (
                <div style={{ padding: "10px 12px", fontSize: 12, color: "var(--ink-3)", fontStyle: "italic" }}>
                  {hasLinkQuery ? "No matching nodes" : linkKindFilter ? "No nodes of this kind" : "Pick a kind tab or type to search"}
                </div>
              )}
            </div>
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
