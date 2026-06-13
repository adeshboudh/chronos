# Chronos — System Design Document

> **Version:** 0.1
> **Date:** June 11, 2026
> **Status:** Draft
> **Author:** Adesh Boudh
> **Derived from:** `chronos_vision.md` v0.3 — all section references (§n) point there unless prefixed "SD".

---

## SD-1. Purpose and Scope

This document turns the product vision into an executable engineering design for **all of v1 (milestones M0–M3)**. It covers module decomposition, the data and index layers, the command API contract, frontend architecture, error handling, migrations, and the testing strategy. Milestones (§11) define _implementation order_; this document defines the _architecture they build into_.

What this document is not: a UI/visual design spec (layout details emerge during dogfooding), an implementation plan (tasks and sequencing live in a separate plan), or a post-v1 design (AI layer, sync, and import bridges are out of scope here, but SD-3 notes where current decisions keep those doors open).

Reading order for implementation: SD-4 (modules) → SD-5 (data layer) → SD-6 (index) → SD-7 (commands) → SD-8 (frontend). SD-12 maps every part to its milestone.

---

## SD-2. Architecture Overview

### SD-2.1 System Shape: Thin Backend with an Escape Hatch

The governing decision, extending §9.2: **Rust does parse, validate, index, and primitive queries — nothing else. All view computation happens in the frontend.** This includes timeline bucketing and clustering, the heaviest computation in v1.

Rationale:

- It honors the §15 risk mitigation: the Rust layer stays thin, synchronous, and boring.
- Timeline _feel_ (cluster density, pill thresholds, band rendering) is the #1 UX risk and will be tuned constantly during M1. Tuning loops must not require Rust rebuilds.
- SQLite windowed queries return hundreds of rows per visible window — trivially cheap over Tauri IPC.

The escape hatch: `query_timeline` carries a `mode` parameter (`raw` | `clustered`). v1 ships `raw` (frontend clusters). If the M1 spike fails the 60 fps budget (§12), clustering moves behind `mode=clustered` in Rust _without breaking the API contract_. Budgets decide, not vibes.

### SD-2.2 Process and Data Flow

```
┌────────────────────────── Tauri app (one process) ──────────────────────────┐
│                                                                              │
│  React frontend (webview)                Rust backend                        │
│  ┌──────────────────────────┐            ┌────────────────────────────────┐  │
│  │ views: timeline, library,│  invoke    │ src-tauri: command wrappers,   │  │
│  │ detail, graph, problems  │──────────▶│ app state, watcher wiring      │  │
│  │                          │  Result<T> │        │            │           │  │
│  │ TanStack Query cache     │◀──────────│        ▼            ▼           │  │
│  │ Zustand UI state         │            │  chronos-core  chronos-index   │  │
│  │                          │  events    │  (domain,      (SQLite cache,  │  │
│  │ invalidate on            │◀╌╌╌╌╌╌╌╌╌╌│   files I/O)    queries, FTS)  │  │
│  │ vault_changed            │            └───────┬──────────────┬─────────┘  │
│  └──────────────────────────┘                    │              │            │
└──────────────────────────────────────────────────┼──────────────┼────────────┘
                                                   ▼              ▼
                                            vault/*.md      .vault/index.db
                                            (source of      (rebuildable
                                             truth)          cache)
```

Single process, no IPC beyond Tauri's webview bridge, no network. All commands are synchronous request/response; the only push channel is backend→frontend events (SD-7.4).

### SD-2.3 Boundary Rules (enforced by crate structure)

1. The frontend never touches the filesystem or SQLite. Only `invoke`.
2. `chronos-core` never touches SQLite. `chronos-index` never writes vault files.
3. `src-tauri` command functions contain no domain logic — they unwrap state, call core/index, map errors.
4. Dependency direction: `src-tauri → chronos-index → chronos-core`. Never reversed.

---

## SD-3. Decision Register

Every concrete technology choice, with rationale and rejected alternatives. Decisions are reversible words until code exists; revisit at milestone boundaries only if a gate forces it.

| #   | Area            | Decision                                                                                        | Rationale                                                                                                                 | Rejected                                                                               |
| --- | --------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| D1  | Shell           | **Tauri 2.x** stable                                                                            | Current major; capability system; mobile door stays open post-v1                                                          | Tauri 1.x (EOL trajectory), Electron (§9.1)                                            |
| D2  | YAML            | **`serde_yaml_ng`** + hand-rolled frontmatter split                                             | `serde_yaml` named in §9.1 is archived (2024); ng is the maintained serde-compatible fork. Frontmatter split is ~20 lines | `serde_yml` (provenance concerns), `saphyr` (no mature serde derive path)              |
| D3  | EDTF            | **Hand-rolled `Edtf` parser** in `chronos-core::edtf` (SD-5.3)                                  | `edtf` crate evaluated at M0; gaps in decade/century/circa/open-interval coverage triggered the planned fallback. ~300 lines, fully property-tested, zero extra deps  | `edtf` crate (insufficient coverage for §6 subset)  |
| D4  | Date math       | **Hand Julian-day-number conversion** (Fliegel–Van Flandern), signed `i64` days from 1970-01-01 | ~30 lines, BCE-safe, property-testable; no calendar-library baggage                                                       | `chrono` (year-range and proleptic edge cases buy nothing here)                        |
| D5  | SQLite          | **`rusqlite`** with bundled SQLite, WAL mode                                                    | §9.1; bundled = no system dependency drift                                                                                | `sqlx` (async machinery contradicts thin-Rust)                                         |
| D6  | Watcher         | **`notify` 6** + 250 ms debounce batching                                                       | §9.1                                                                                                                      | —                                                                                      |
| D7  | IPC types       | **specta + tauri-specta** generate `bindings.ts` from Rust types                                | Single source of truth; zero type drift between Rust and TS                                                               | Hand-written TS types (drift), `ts-rs` (fallback if tauri-specta blocks at M0)         |
| D8  | Frontend data   | **TanStack Query** over `invoke`                                                                | Cache, request dedup, targeted invalidation from `vault_changed`                                                          | Hand-rolled fetch state (reinvents it badly)                                           |
| D9  | UI state        | **Zustand**                                                                                     | Tiny; "UI state only" (§9.2) needs nothing more                                                                           | Redux Toolkit (ceremony), Context-only (re-render churn)                               |
| D10 | Timeline render | **Canvas 2D track + DOM overlay** for labels/hit targets                                        | 60 fps with thousands of marks; DOM overlay keeps text crisp and clickable                                                | Pure SVG/DOM (fps risk at density), WebGL (complexity unjustified before spike data)   |
| D11 | Graph view      | **React Flow (@xyflow/react)** + **elkjs** layered layout                                       | Local graphs are small (≤200 nodes); layered layout reads as time when ranked by `sort_key`                               | Cytoscape (non-React idioms), d3-force (hairball aesthetics; §13 forbids the hairball) |
| D12 | Markdown editor | **CodeMirror 6**, markdown mode                                                                 | Light, modular; no WYSIWYG in v1                                                                                          | Monaco (weight), TipTap (rich-text scope creep)                                        |
| D13 | Styling         | **Tailwind + shadcn/ui** primitives, one light theme                                            | Solo-dev speed; shadcn components are vendored code, not a dependency ceiling                                             | Hand-rolled CSS system (slower), MUI (theme weight)                                    |
| D14 | State of search | SQLite **FTS5**, `unicode61 remove_diacritics 2` tokenizer                                      | §8.4; diacritic folding helps transliterated aliases                                                                      | External search engine (absurd at this scale)                                          |
| D15 | Lens storage    | **`.vault/lenses.yaml`**                                                                        | Lenses are user data → files-outlive-the-app applies (§12); trivially versionable                                         | Storing in index.db (cache must stay disposable)                                       |
| D16 | Test frameworks | `proptest` + `criterion` (Rust), `vitest` (TS)                                                  | Property tests fit EDTF/sort-key invariants; criterion pins §12 budgets                                                   | —                                                                                      |

---

## SD-4. Module Map

Cargo workspace; React app at repo root under `src/`.

```
chronos/
├── src-tauri/                  # Tauri shell crate
│   └── src/
│       ├── main.rs             # builder, managed state (VaultHandle), watcher startup
│       ├── commands.rs         # #[tauri::command] wrappers — no logic
│       ├── events.rs           # vault_changed / index_progress / problems_updated emitters
│       └── error.rs            # ApiError (SD-7.3), From<CoreError>, From<IndexError>
├── crates/
│   ├── chronos-core/           # domain crate — no SQLite, no Tauri
│   │   └── src/
│   │       ├── model.rs        # Node (enum over 5 kinds), Link, Draft types
│   │       ├── frontmatter.rs  # split, parse, canonical serialize (round-trip policy SD-5.2)
│   │       ├── edtf.rs         # Edtf type: parse, precision, spans, sort keys, display
│   │       ├── validate.rs     # problem codes, save-time + index-time rule sets
│   │       ├── vault.rs        # layout, scan, atomic read/write, assets copy, config.yaml
│   │       └── slug.rs         # slugify, uniqueness, rename refactor planning
│   ├── chronos-index/          # SQLite crate — depends on chronos-core
│   │   └── src/
│   │       ├── schema.rs       # DDL, index-schema versioning (drop+rebuild on mismatch)
│   │       ├── indexer.rs      # full build, mtime-incremental, single-node upsert/remove
│   │       └── queries.rs      # timeline window, local_graph CTE, search, problems, lists
│   └── chronos-devtools/       # bin: synthetic vault generator (SD-11.3)
├── src/                        # React + TS frontend
│   ├── bindings.ts             # GENERATED by tauri-specta — do not edit
│   ├── api/                    # TanStack Query hooks per command; invalidation map
│   ├── stores/                 # Zustand: view, selection, timeline viewport, lens draft
│   ├── views/                  # timeline/, library/, detail/, graph/, problems/
│   ├── components/             # shared: EdtfInput, LinkEditor, NodeCard, FilterBar
│   └── timeline/               # pure functions: bucketing, clustering, lane packing (vitest target)
└── docs/
```

Why a workspace and not one crate: `cargo test -p chronos-core` runs the domain suite without compiling Tauri; the dependency arrows in SD-2.3 become compiler-enforced instead of convention.

---

## SD-5. Data Layer (`chronos-core`)

### SD-5.1 Domain Types

```rust
pub enum Node { Event(Event), Document(Document), Entity(Entity), Concept(Concept), Claim(Claim) }

pub struct Event {
    pub id: Slug,                  // filename stem — never serialized to frontmatter
    pub title: String,
    pub date: EventDate,           // enforces the invariant by construction
    pub tags: Vec<String>,
    pub entities: Vec<Slug>,       // lightweight refs (§5.1) — distinct from `involves` edges
    pub concepts: Vec<Slug>,
    pub links: Vec<Link>,
    pub body: String,              // markdown after closing `---`
}

pub enum EventDate {               // §5.1 invariant is unrepresentable-wrong
    Point(Edtf),
    Range { start: Edtf, end: Option<Edtf> },   // None = ongoing
}

pub struct Link {
    pub to: Slug,
    pub relation: Relation,        // enum of the ten §5.6 relations
    pub note: Option<String>,
    pub confidence: Option<Confidence>,   // established | likely | disputed | speculative
    pub sources: Vec<Slug>,
    pub role: Option<String>,      // validated: only meaningful on `involves`
}
```

Document, Entity, Concept, Claim follow §5.2–5.5 field-for-field. All five carry `tags`, `links`, `body`. `Draft` variants (same shape, `id` optional) are the input to `upsert_node`.

The `Relation` enum embeds the canonical-direction table (§5.6) as a function: `fn allowed(&self, from: Kind, to: Kind) -> bool`. `related_to` is stored in whichever direction it was created; the duplicate-direction check (SD-5.4) treats it as symmetric.

### SD-5.2 Frontmatter: Parse and Round-Trip Policy

A node file is: `---\n` + YAML + `\n---\n` + markdown body. The splitter is hand-rolled (find the closing delimiter at line start); YAML parses via `serde_yaml_ng` into the typed structs above. Unknown fields are collected into a `BTreeMap` sidecar and **written back verbatim** — hand-editors and future schema versions can add fields without the app destroying them.

**Round-trip policy:** the body is preserved byte-exact, always. The frontmatter block is _re-serialized canonically_ on app save: fixed field order per kind, consistent quoting, lists inline when short. Consequence: YAML comments inside frontmatter do not survive an app save. This is the Obsidian-equivalent trade-off and is documented user-facing. Hand edits to _values_ always survive (they are parsed and re-written).

### SD-5.3 EDTF Engine

The `edtf` crate parses the §6 subset; our wrapper type owns everything the crate doesn't:

```rust
pub struct Edtf {
    raw: String,            // exactly as written in frontmatter
    precision: Precision,   // Day | Month | Year | Decade | Century
    circa: bool,
    span_start: i64,        // signed days from 1970-01-01 (JDN math, BCE-safe)
    span_end: i64,          // last day covered at this precision
}
```

- **Spans, not points.** `1962` covers `[1962-01-01, 1962-12-31]`; `194X` covers the decade; `19XX` the century. A day-precision date has `span_start == span_end`. The timeline's fuzzy bands and the index's overlap queries both read these spans directly.
- **Sort key = `span_start`.** _Deviation from §6, which says midpoint_ — recorded in SD-13. Start-ordering matches calendar conventions ("the 1940s" sorts before every 1940s event, not after the 1944 ones); the span columns carry the width that midpoint+span was meant to encode.
- **Display:** `-2599` → "2600 BC"; `1947-08~` → "c. Aug 1947"; `194X` → "1940s"; `2022-02-24/..` → "24 Feb 2022 – ongoing". Astronomical years never reach the UI (§6).
- **Input grammar** (forms accept, preview chip confirms): ISO forms (`1947-08-15`, `1991-07`, `1962`); natural day/month ("15 Aug 1947", "August 1947"); BCE ("2600 BC"/"BCE", serialized to `-2599`); decades ("1940s" → `194X`); centuries ("1800s" → `18XX`); circa prefixes ("c.", "ca.", "circa", "~"); ranges ("A – B", "A to B", `A/B`); open ranges ("A – ongoing", `A/..`). Anything else: the preview chip shows the parse failure before save ever fails.

JDN conversion is the Fliegel–Van Flandern algorithm over the proleptic Gregorian calendar, property-tested (SD-11.1). Year 0 = 1 BC (astronomical numbering, §6).

### SD-5.4 Validation Model

One rule set, two call sites (§8.5: write time _and_ index time). Output is `Vec<Problem>`; a problem has `code`, `severity`, `message`, `file_path`, optional `node_id`.

| Code               | Severity | Rule                                                                                |
| ------------------ | -------- | ----------------------------------------------------------------------------------- |
| `E_YAML_PARSE`     | error    | Frontmatter is not valid YAML / no closing delimiter                                |
| `E_KIND`           | error    | `kind` missing or not one of the five                                               |
| `E_FIELD`          | error    | Required field missing (`title`/`name`/`statement`), wrong type, unknown enum value |
| `E_DATE_INVARIANT` | error    | Event has both `date` and `start_date`, or neither (§5.1)                           |
| `E_EDTF`           | error    | Date string outside the supported EDTF subset                                       |
| `E_RELATION_KIND`  | error    | Link endpoints violate the canonical-direction table (§5.6)                         |
| `E_DUP_DIRECTION`  | error    | Same fact stored in both directions (checked against index)                         |
| `E_LINK_DANGLING`  | warning  | Link/`entities`/`concepts`/`sources` target does not exist (yet)                    |
| `E_SLUG_DUP`       | error    | Two files share a stem across kind directories (IDs are vault-global)               |
| `W_ASSET_MISSING`  | warning  | Document `file_path` points at nothing under `assets/`                              |

**Save policy:** errors block an app save (forms cannot legitimately produce them); warnings never block — a dangling target may simply not be written yet. **Index policy:** nothing blocks. A file with errors is indexed as deep as parsing allows (worst case: id, file_path, raw body in FTS) and its problems recorded — never dropped, never a crash (§8.5).

### SD-5.5 Vault I/O

- **Scan:** walk exactly `events/ documents/ entities/ concepts/ claims/` for `*.md`; stem = id; dotfiles and other directories ignored. `assets/` is never parsed.
- **Atomic writes:** every file write goes temp-file-in-same-directory → `rename`. Crash mid-save can never half-write a node.
- **Write mutex:** one process-wide async-free mutex over all mutating vault operations (save, delete, rename, attach, migrate). Chronos is single-process; this is sufficient and simple.
- **Assets:** `attach_file` copies into `assets/`, collision-suffixing the filename (`report.pdf`, `report-2.pdf`); stores the vault-relative path (§5.2). Deleting a Document does _not_ delete its asset in v1 (cheap, safe; an orphan-sweep utility is post-v1).
- **Config:** `.vault/config.yaml` holds `schema_version` (integer, starts at 1) and vault display name. Missing `.vault/` ⇒ first run ⇒ created.

### SD-5.6 Slugs and Rename Refactoring

- Slugify: lowercase, ASCII-fold diacritics, non-alphanumerics → `-`, collapse repeats, trim; collision appends `-2`, `-3`, … Slugs are vault-global (links don't carry kind, so `events/x.md` and `claims/x.md` colliding would make `to: x` ambiguous — hence `E_SLUG_DUP`).
- Rename pipeline (under the write mutex):
  1. Query index for all inbound references: `links.to_id`, `links.sources`, event `entities[]`/`concepts[]`.
  2. Rewrite each referrer's frontmatter (atomic writes).
  3. Rename the file itself.
  4. Reindex the touched set; emit one `vault_changed`.
  5. Return `RenameReport { refs_rewritten, files_touched }`.

  Failure mid-pipeline leaves some references updated and some not — but every leftover is a dangling-link _warning_ pointing at the old id, visible in Problems, fixable by re-running the rename. No partial state is silent. (The alternative — staging full copies for rollback — is complexity v1 doesn't need; files-as-truth plus a visible Problems panel is the recovery mechanism.)

---

## SD-6. Index Layer (`chronos-index`)

### SD-6.1 Lifecycle

```
open vault
  ├─ .vault/index.db missing, or index-schema version ≠ built-in → FULL BUILD
  │    (walk vault → parse+validate all → bulk insert in one transaction)
  │    budget: < 5 s at 10k nodes (§12), criterion-enforced
  └─ else INCREMENTAL: diff (file_path, mtime) vault vs nodes table
       → reparse changed/new, delete vanished, fix problems table

app save  → write file, then upsert that node's rows in the same command call
            (write-through; no watcher round-trip; UI sees consistency immediately)
external  → notify event → 250 ms debounce, batch by path
edit        → upsert/remove changed nodes → revalidate cross-ref problems
            → emit vault_changed { changed, removed, source: "external" }

manual    → reindex(full=true) command wired to a "Rebuild index" button; also
            CLI flag --reindex. The cache must always be cheap to throw away.
```

Index-schema migrations do not exist: the DDL embeds a version; mismatch ⇒ drop and full rebuild. Only _vault_ schema migrations are real migrations (SD-9.3).

WAL mode. One writer connection guarded by the write mutex; a small read-only pool serves queries. `synchronous=NORMAL` (the database is a cache; files are the durability story).

### SD-6.2 Schema (full DDL)

```sql
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
-- keys: index_schema_version, vault_schema_version, last_full_build_at

CREATE TABLE nodes (
    id           TEXT PRIMARY KEY,             -- filename stem (slug)
    kind         TEXT NOT NULL,                -- event|document|entity|concept|claim
    title        TEXT NOT NULL,                -- title|name|statement, per kind
    date_raw     TEXT,                         -- EDTF exactly as written
    sort_key     INTEGER,                      -- span_start, signed days from epoch
    sort_key_end INTEGER,                      -- span end; NULL only when date_raw IS NULL
    ongoing      INTEGER NOT NULL DEFAULT 0,   -- open-ended range (end = +infinity)
    precision    TEXT,                         -- day|month|year|decade|century
    circa        INTEGER NOT NULL DEFAULT 0,
    tags         TEXT NOT NULL DEFAULT '[]',   -- JSON array
    meta         TEXT NOT NULL DEFAULT '{}',   -- kind-specific JSON: entity{type,aliases},
                                               -- claim{status}, document{url,archived_url,
                                               -- file_path,source,published_*}
    file_path    TEXT NOT NULL,
    mtime        INTEGER NOT NULL
);
CREATE INDEX idx_nodes_kind ON nodes(kind);
CREATE INDEX idx_nodes_window ON nodes(sort_key, sort_key_end);

CREATE TABLE links (
    id         INTEGER PRIMARY KEY,
    from_id    TEXT NOT NULL,
    to_id      TEXT NOT NULL,                  -- may dangle; recorded in problems
    relation   TEXT NOT NULL,
    role       TEXT,
    confidence TEXT,
    note       TEXT,
    sources    TEXT NOT NULL DEFAULT '[]'      -- JSON array of document ids
);
CREATE INDEX idx_links_from ON links(from_id);
CREATE INDEX idx_links_to   ON links(to_id);

CREATE TABLE node_refs (                       -- event frontmatter entities[]/concepts[]
    node_id   TEXT NOT NULL,                   -- (lightweight refs, distinct from links)
    ref_id    TEXT NOT NULL,
    ref_field TEXT NOT NULL,                   -- 'entities' | 'concepts'
    PRIMARY KEY (node_id, ref_id, ref_field)
);
CREATE INDEX idx_refs_ref ON node_refs(ref_id);

CREATE TABLE problems (
    id        INTEGER PRIMARY KEY,
    node_id   TEXT,
    file_path TEXT NOT NULL,
    code      TEXT NOT NULL,
    severity  TEXT NOT NULL,                   -- 'error' | 'warning'
    message   TEXT NOT NULL
);

CREATE VIRTUAL TABLE node_fts USING fts5(
    id UNINDEXED, title, body, tags, aliases,
    tokenize = 'unicode61 remove_diacritics 2'
);
```

FTS content (including bodies) is stored in the FTS table itself and synced by the indexer on every upsert — no triggers, because the indexer is the single writer and bodies deliberately do not live in `nodes`.

### SD-6.3 Query Designs

**Timeline window** — overlap semantics, so range events and fuzzy spans appear in any window they touch:

```sql
SELECT ... FROM nodes
WHERE kind = 'event'
  AND sort_key IS NOT NULL
  AND sort_key <= :win_end
  AND (ongoing = 1 OR sort_key_end >= :win_start)   -- sort_key_end always set when dated (SD-6.2)
  -- plus filter predicates (below)
ORDER BY sort_key
LIMIT :cap;                 -- cap ~2000 rows; response carries total_count
```

Filters (`tags`, `entities`, `concepts`) compile to `EXISTS` subqueries: tags via `json_each(nodes.tags)`; entity/concept filters match the **union** of `node_refs` rows and `involves`/relevant `links` rows — a filter for an entity must catch both the lightweight field reference and the explicit edge. The same `Filters` struct serves `list_nodes`, `query_timeline`, `search`, and is the payload a Lens persists (SD-8.6).

**Local graph** — recursive CTE from the focus id, following links in _both_ directions, depth ≤ 2, optional relation whitelist; distinct nodes capped at 200 with a `truncated` flag. The §13 hairball stays structurally impossible.

**Search** — `node_fts MATCH :query` ranked by `bm25(node_fts, 8.0, 2.0, 1.0, 4.0)` (title and aliases weighted above body), `snippet()` for context, optional kind filter via join, limit 50. Budget < 100 ms (§12).

---

## SD-7. Command API (`src-tauri`)

### SD-7.1 Conventions

- Every command is **synchronous**, returns `Result<T, ApiError>`, and is a thin wrapper (SD-2.3).
- All request/response types derive `specta::Type`; **tauri-specta generates `src/bindings.ts`** at build time. The generated file is the only API surface the frontend imports.
- Mutating commands acquire the write mutex, perform file write(s) then index write-through, then emit events, then return the fresh state — the caller never refetches what the response already carries.

### SD-7.2 Command Catalog

| Command          | Signature → Returns                                      | Notes                                                                                                                                             |
| ---------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_nodes`     | `(kind?, filters?, limit?, offset?) → Page<NodeSummary>` | Library view; sorted by `sort_key`, then title                                                                                                    |
| `get_node`       | `(id) → NodeDetail`                                      | Frontmatter + body + resolved inbound/outbound links (with endpoint titles) + node's problems                                                     |
| `upsert_node`    | `(draft, dry_run = false) → NodeDetail`                  | `dry_run=true` validates and returns problems + normalized EDTF _without writing_ — powers live form validation; no validation logic exists in TS |
| `delete_node`    | `(id) → DeleteReport`                                    | Report lists references that became dangling                                                                                                      |
| `rename_node`    | `(id, new_id) → RenameReport`                            | SD-5.6 pipeline                                                                                                                                   |
| `query_timeline` | `(window, filters?, mode = "raw") → TimelineSlice`       | `raw`: events with spans; `clustered`: reserved escape hatch (SD-2.1)                                                                             |
| `local_graph`    | `(id, depth = 1, relations?) → GraphSlice`               | Capped 200 nodes, `truncated` flag                                                                                                                |
| `search`         | `(query, kinds?, limit = 50) → SearchHit[]`              | FTS bm25 + snippet                                                                                                                                |
| `list_problems`  | `() → Problem[]`                                         | Problems panel                                                                                                                                    |
| `reindex`        | `(full = false) → IndexReport`                           | Manual rebuild; emits `index_progress` during                                                                                                     |
| `attach_file`    | `(node_id, src_path) → NodeDetail`                       | Copy into `assets/` (SD-5.5); document nodes only                                                                                                 |
| `lens_list`      | `() → Lens[]`                                            | From `.vault/lenses.yaml`                                                                                                                         |
| `lens_save`      | `(lens) → Lens[]`                                        | Upsert by name                                                                                                                                    |
| `lens_delete`    | `(name) → Lens[]`                                        |                                                                                                                                                   |

Fourteen commands against the vision's "roughly eight" (§9.2) — deviation recorded in SD-13; rename, attach, problems, and lenses each earn a seat, and none adds domain logic to the shell.

### SD-7.3 Error Taxonomy

```rust
pub enum ApiError {
    Validation { problems: Vec<Problem> },  // form-level; never a toast
    NotFound   { id: String },
    SlugConflict { id: String },
    Io         { message: String },         // disk full, permissions, vault moved
    Index      { message: String },         // SQLite failure; UI offers "Rebuild index"
}
```

Serialized as `{ code, message, data }`. Frontend mapping: `Validation` → inline field errors; `SlugConflict` → rename prompt; `Io`/`Index` → toast with action; `NotFound` → stale-cache invalidation then re-fetch.

### SD-7.4 Backend → Frontend Events

| Event              | Payload                                                         | Emitted on                                 |
| ------------------ | --------------------------------------------------------------- | ------------------------------------------ |
| `vault_changed`    | `{ changed: [id], removed: [id], source: "app" \| "external" }` | Every successful mutation; watcher batches |
| `index_progress`   | `{ phase, done, total }`                                        | Full builds and `reindex`                  |
| `problems_updated` | `{ error_count, warning_count }`                                | Whenever the problems table changes        |

The frontend's invalidation map turns `vault_changed` into targeted TanStack invalidations: per-id detail queries for `changed`/`removed`, plus the coarse keys (`list`, `timeline`, `graph`, `search`) — correctness first, granularity tuned later if profiling demands it.

---

## SD-8. Frontend Architecture

### SD-8.1 State Model

Two stores, strict separation:

- **Server state = TanStack Query.** One hook per command in `src/api/`; query keys: `['node', id]`, `['list', kind, filtersHash]`, `['timeline', windowQuantized, filtersHash]`, `['graph', id, depth]`, `['search', q]`, `['problems']`. Mutations write through command responses into the cache (`setQueryData`) so the UI updates without refetch.
- **UI state = Zustand.** Active view, selected node id, timeline viewport (center day + days-per-pixel), active filters/lens draft, panel open/closed. Nothing here survives restart except via window state Tauri persists.

No router: a desktop tool with a view enum in the store; "navigation" is `setView` + selection.

### SD-8.2 View Structure

```
┌──────────────────────────────────────────────────────────────┐
│ toolbar: view switch · FilterBar · Lens switcher · search box │
├──────────────────────────────────────────────┬───────────────┤
│ main surface (one of):                       │ Detail panel  │
│   Timeline   — canvas track + overlay        │ (selected     │
│   Library    — virtualized filterable list   │  node: fields,│
│   Graph      — React Flow around focus node  │  body, links, │
│   Problems   — table → click opens node      │  link editor) │
└──────────────────────────────────────────────┴───────────────┘
```

The Detail panel is permanent (right side); every view drives it through selection. Forms open in the panel (create = prefilled kind form). The FilterBar compiles to the shared `Filters` struct — the same object the timeline queries with and a Lens saves.

### SD-8.3 Timeline (the M1 spike)

- **Rendering:** Canvas 2D draws the track — lane-packed range bands, point marks, gradient **fuzzy bands** for decade/century/circa spans, cluster pills. A DOM overlay positions labels and invisible hit targets for the visible marks (text stays crisp; clicks stay accessible). Hit-testing: binary search over x-sorted visible marks.
- **Viewport math:** zoom is continuous days-per-pixel on a log scale, clamped between century-per-screen and day-per-screen (6 orders, §15). Pan = drag/wheel; rAF-driven redraws.
- **Data flow:** viewport → window quantized to the current zoom band (so pans within a band hit the TanStack cache) → `query_timeline(raw)` → pure functions bucket → cluster → lane-pack → draw. The pure pipeline lives in `src/timeline/` and is vitest-covered.
- **Clustering rule (v1 starting point, tuned in spike):** bucket width = whatever spans ~24 px at current zoom; a bucket holding > 3 marks renders one pill with a count; clicking a pill zooms to that bucket. `part_of` children collapse into the parent band when the parent renders narrower than ~120 px.
- **Spike exit criteria (M1 gate, measured on the 5k synthetic vault with BCE data):** sustained pan ≥ 60 fps; window query < 30 ms; bucket+cluster+pack < 16 ms per frame's data. Any failure → clustering moves to Rust behind `mode="clustered"`; the frontend keeps render-only. The API does not change either way (SD-2.1).

### SD-8.4 Graph View

React Flow nodes = `NodeCard` (kind-colored, title, date chip); edges labeled by relation, styled by confidence — `established` solid, `likely` solid-thin, `disputed` dashed, `speculative` dotted (§5.6 styling note). Layout: elkjs `layered`, rank source = `sort_key` where present, so causality reads left→right in time order. Controls: depth 1–2 toggle, relation filter chips, click-through to re-focus. 200-node cap arrives from the backend already enforced.

### SD-8.5 Forms and Validation UX

Per-kind forms; CodeMirror 6 for the body. The `EdtfInput` component fires debounced `upsert_node(draft, dry_run=true)` and renders the preview chip from the response ("15 Aug 1947 → day · `1947-08-15`", "2600 BC → year · `-2599`") plus any problems inline. The link editor: target picker = search-as-you-type over `search`, relation dropdown filtered to relations whose canonical direction admits the two endpoint kinds, optional note/confidence/sources/role fields per §5.6.

### SD-8.6 Problems Panel and Lenses

Problems: table of `list_problems()` (severity icon, code, message, file), row click selects the node; badge count in the toolbar from `problems_updated`. Lenses: a Lens = `{ name, filters: Filters, view }`; the switcher applies it in one click (§10.2); persisted via `lens_*` commands into `.vault/lenses.yaml`.

---

## SD-9. Cross-Cutting

### SD-9.1 Error Handling End-to-End

Rust: `thiserror` error types per crate; `CoreError`/`IndexError` → `ApiError` in the shell — conversion is the only error code in `src-tauri`. Panics: Tauri's default handler logs; the index is disposable and the vault is atomic-write-only, so a crash never corrupts user data. Frontend: the SD-7.3 mapping table; one toast component; `Validation` never toasts.

### SD-9.2 Performance Budgets → Enforcement

| Budget (§12)              | Enforced by                                                                                                                               |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Reindex < 5 s @ 10k nodes | criterion bench on synthetic 10k vault, run via a scripted bench task (`just bench` / shell script; wire into CI when the repo gains one) |
| Search < 100 ms           | criterion bench, FTS query on 10k vault                                                                                                   |
| Timeline 60 fps           | M1 spike protocol (SD-8.3) + dev-mode fps overlay kept behind a flag                                                                      |
| Cold start < 2 s          | Incremental startup path (SD-6.1) measured on 10k vault with warm index                                                                   |

Budgets are tested against the _synthetic_ vault so regressions surface before real vaults grow that large.

### SD-9.3 Vault Schema Migrations

`vault_schema_version` (config.yaml) vs the app's supported version. Older vault: the migrator presents a **dry-run report** (files to change, per-file diff summary), requires explicit confirmation, then rewrites frontmatter atomically file-by-file and bumps the version. A `migration-<from>-<to>.log` lands in `.vault/`. No automatic backups — the user-facing docs position git as the vault's backup story (§8.1); the confirm dialog reminds. Newer vault than app: read-only mode with an upgrade prompt — never write down-version.

### SD-9.4 Platforms

Linux is the dev/dogfood platform; Windows/macOS are Tauri build targets validated at M3, not gates before that. No platform-specific code paths are anticipated (notify, rusqlite, Tauri all abstract them).

---

## SD-10. Security & Privacy Posture

Local-first means the threat model is small but not empty: vault paths are user-chosen (no path traversal outside the vault root — every file operation resolves against and must remain under the vault root); `attach_file` is the only command touching foreign paths and it only _reads_ them; Tauri capability allowlist exposes exactly the fourteen commands; the webview loads only bundled assets (no remote content); external URLs in documents open via the OS browser (`opener` plugin), never in-webview. No telemetry, no network calls in v1 — trivially auditable because the binary contains no HTTP client.

---

## SD-11. Testing Strategy

### SD-11.1 `chronos-core` (unit + property)

- **EDTF round-trip:** `parse(s).serialize() == s` for all supported forms (proptest generators per form).
- **Sort-key total order:** generated date pairs ordered by `span_start` agree with calendar intuition, BCE included; JDN math cross-checked against known anchors (1970-01-01 = 0, 1947-08-15, year 0 = 1 BC boundaries).
- **Date invariant:** `EventDate` construction + frontmatter-level rejection cases.
- **Validation table:** one fixture file per problem code in SD-5.4, asserting exactly that code.
- **Rename refactor:** fixture vault → rename → assert every reference class rewritten (links, sources, entities[], concepts[]) and body untouched.
- **Round-trip policy:** unknown frontmatter fields survive a save.

### SD-11.2 `chronos-index` (integration on fixture vaults)

Full build correctness; incremental scenarios (modify / delete / add externally, mtime diffing); window-overlap queries including open ranges and century spans straddling the window edge; filter union semantics (node_refs ∪ links); local-graph depth and cap; FTS ranking sanity (title beats body; alias hits work); problems lifecycle (fix the file → problem clears).

### SD-11.3 Synthetic Vault Generator (`chronos-devtools`)

One binary, deterministic seed: `chronos-devtools gen --events 5000 --bce --out path`. Produces configurable event density across -3000…2026, range/point mix, `part_of` hierarchies, link webs, deliberate problem files. Drives the M1 spike, the criterion benches, and doubles as the demo vault.

### SD-11.4 Frontend

vitest on the pure pipeline (`bucket`, `cluster`, `lanePack`, viewport math) with golden cases at zoom extremes. Component tests only where logic hides (EdtfInput debounce/preview, link-editor relation filtering). **No E2E harness in v1:** tauri-driver remains immature, and the milestone dogfood gates (§11) are deliberate end-to-end validation by design. Revisit post-v1.

### SD-11.5 Command Layer

Stays logic-free; covered through core/index suites plus a smoke test that the specta-generated bindings compile in TS strict mode (type drift breaks the build, not runtime).

---

## SD-12. Milestone Mapping (§11)

| Piece                                                                        | Milestone | Notes                                                            |
| ---------------------------------------------------------------------------- | --------- | ---------------------------------------------------------------- |
| Workspace scaffold, config, CI script                                        | M0        |                                                                  |
| chronos-core: types, frontmatter, EDTF engine, validation, vault I/O, slugs  | M0        | EDTF complete up front — forms need it day one                   |
| chronos-index: schema, full + incremental build, list/get queries            | M0        |                                                                  |
| Commands: list/get/upsert(+dry_run)/delete/reindex/attach_file/list_problems | M0        | Problems _UI_ waits for M3; the command ships with the validator |
| Frontend shell: Library, Detail panel, per-kind forms, EdtfInput             | M0        | Events + Documents forms first (§11 M0)                          |
| `rename_node` + UI                                                           | M1        | Needed once the 50-event vault makes typos painful               |
| `chronos-devtools` generator                                                 | M1        | Before the timeline, feeding the spike                           |
| `query_timeline`, timeline view, clustering pipeline, spike protocol         | M1        | The technical spike (§15)                                        |
| Link editor with edge metadata; Claims forms + status                        | M2        |                                                                  |
| `local_graph` + Graph view                                                   | M2        | v1-done gate lives here (§11)                                    |
| `search` + FTS UI                                                            | M3        |                                                                  |
| Lenses (commands + switcher)                                                 | M3        |                                                                  |
| Problems panel UI (`list_problems` exists from M0; UI lands here)            | M3        |                                                                  |
| File watcher (notify wiring + external-edit flow)                            | M3        | §11 places it in M3; until then write-through covers app edits   |
| Theme polish; Windows/macOS build validation                                 | M3        |                                                                  |

---

## SD-13. Deviations from the Vision Doc

Honest divergences, each traceable:

1. **Fourteen commands, not "roughly eight"** (§9.2). Rename, attach, problems, reindex, and three lens commands are real surface the workflows in §10 require. The shell stays logic-free, which is what the constraint was protecting.
2. **`serde_yaml_ng` replaces `serde_yaml`** (§9.1). Upstream archived in 2024.
3. **`sort_key` = span start, not midpoint** (§6). Start-ordering matches calendar convention and makes window SQL simpler; `sort_key_end` + `precision` carry everything midpoint-plus-span encoded. The `ongoing` column replaces an end-sentinel.
4. **Watcher ships M3** (per §11's own M3 list) even though §8.5/§11 "included" list reads as if always-on; write-through indexing covers all app-originated edits from M0, so only externally-edited-while-open vaults wait for M3.
5. **Local graph hard cap (200 nodes)** — not in the vision; protects the §13 no-hairball stance and IPC payloads.
6. **Document asset deletion is deferred** — deleting a Document leaves its file in `assets/` (safe default; orphan sweep post-v1).
7. **Colliding slugs index as problems only** — when two files share a stem, none of the colliding files get index rows (every `to:` reference to that id would be ambiguous); each file is flagged `E_SLUG_DUP`. "Indexed as far as possible" (§8.5) for these files is the problems table itself.

---

## SD-14. Open Questions (non-blocking)

1. **tauri-specta maturity** — verify at M0 scaffold; fallback `ts-rs` + hand-wired invoke typing (D7).
2. ~~**`edtf` crate coverage**~~ — **resolved M0**: hand-rolled parser shipped (D3 updated). Covers decade/century/circa/open-interval/BCE; 25 unit tests + 3 proptests.
3. **Cluster pill thresholds** (24 px buckets, >3 marks, 120 px collapse) are starting guesses; the M1 spike owns the final numbers.
4. **Lens schema** may want per-view extras (timeline zoom? graph depth?) — decide when Lenses land (M3), `lenses.yaml` is versioned by `vault_schema_version` either way.

---

_End of system design v0.1. Implementation plans (per milestone) derive from SD-12._
