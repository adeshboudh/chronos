# Chronos — Product Vision Document

> **Version:** 0.4
> **Date:** June 21, 2026
> **Status:** Refined Draft
> **Author:** Adesh Boudh
> **Changes from v0.3:** see §18 Changelog

---

## 1. The Problem

Most knowledge management tools treat notes as flat documents linked by mentions. They have no concept of time as a first-class dimension, no native model for causality, and no way to ask: _why did this happen?_

A researcher studying AI development, an analyst tracking political history, a student mapping ancient civilizations, or a journalist investigating a policy outcome all share the same need: they want to map a domain across time, connect evidence to events, and trace cause-and-effect chains through primary sources. No existing tool is built specifically for this workflow.

- Obsidian is the closest tool — strong local vault, good graph view — but its graph is atemporal and link-agnostic. Every edge means the same thing. Canvas has no native timeline, and core plugins are closed source.
- Notion / Roam / Logseq are note apps pretending to be knowledge graphs. Time is a property, not an axis.
- Timeline tools (Aeon Timeline, TimelineJS, Time.Graphics) render events visually but lock data in proprietary or shallow formats, with no open vault, no typed graph layer, and no source-grounded reasoning model.
- Graph databases (Neo4j, Memgraph) have the right data model but are infrastructure, not a thinking tool.

**The gap:** There is no local-first desktop application that combines a temporal timeline, a typed knowledge graph, and source-backed document attachment — built for individual researchers and serious learners.

---

## 2. The Vision

Chronos is a local-first desktop application for building temporal knowledge maps.

It lets users collect documents, articles, and papers; anchor them to events on a timeline; connect those events through typed causal and relational edges; record and test claims against evidence; and trace why things happened — across any domain, entirely offline, with full ownership of their data.

Positioning, technical:

> **"A local-first temporal knowledge graph for people who study complex topics through evidence, chronology, and causality."**

Positioning, plain:

> **"Map what happened, why it happened, and how you know — on a timeline you own."**

Chronos is domain-general by design. The same vault model must serve a study of Indian political history (1947–2025), the development of AI (1959–2025), the history of space missions, or ancient Indian history (2000 BC – 1600 AD). Any domain where events, actors, evidence, and causality interact over time is in scope — including timescales measured in centuries and dates known only approximately.

---

## 3. Target Users

Chronos is built for individuals doing deep, source-grounded research across evolving domains:

- **Researchers and academics** — mapping the evolution of a scientific field, tracking how theories develop and contradict each other over time.
- **Journalists and investigators** — building causal chains from sources, connecting people, organisations, and events across a timeline of evidence.
- **Historians** — structuring political, social, or technological history with primary sources attached to events, from ancient to contemporary periods.
- **Serious self-learners** — studying domains like AI development, political history, geopolitics, space programmes, or economics with a reasoning-first approach rather than passive note-taking.
- **Analysts** — tracking how policy, legislation, or institutional decisions propagate into downstream events.

Chronos is not a team collaboration tool, a project manager, or a general-purpose notes app. It is a reasoning workspace for individuals.

---

## 4. Core Promise

Chronos makes four commitments to every user:

1. **Own your data.** Everything is local by default. No cloud required to read, write, or query your knowledge base. Your data outlives the app.
2. **Think in time.** Dates and date ranges are first-class primitives, not metadata fields — including BCE dates, approximate dates, and century-level precision. The timeline is a core view, not a plugin.
3. **Explain connections.** Links between nodes are typed _and annotated_. "Causes" is not the same as "mentions" — and every causal edge can carry your reasoning, your confidence level, and the documents that support it. An interpretation is never just an arrow.
4. **Stay source-grounded.** Every event, claim, and connection can point back to a document, article, paper, or URL. Interpretation is always traceable to evidence.

---

## 5. Core Object Model

Chronos organises all knowledge into **six object types**: five node types and one edge type.

### 5.1 Event

Something that happened at a point in time or over a date range.

| Field         | Type          | Notes                             |
| ------------- | ------------- | --------------------------------- |
| `kind`        | literal       | `"event"`                         |
| `title`       | string        | Short descriptive name            |
| `date`        | EDTF date     | Point-in-time date (see §6)       |
| `start_date`  | EDTF date     | For range events                  |
| `end_date`    | EDTF date     | For range events; empty = ongoing |
| `description` | markdown body | Freeform analysis                 |
| `tags`        | list[string]  | Thematic labels                   |
| `entities`    | list[id]      | Referenced entity IDs             |
| `concepts`    | list[id]      | Referenced concept IDs            |

**Date invariant (validated):** an event has _either_ `date` _or_ `start_date` (with optional `end_date`) — never both, never neither. An empty `end_date` on a range means the event is ongoing.

The node's ID is its filename (see §8.5); there is no `id` field in frontmatter.

### 5.2 Document

A source artifact — local file, web article, research paper, or any combination.

| Field            | Type          | Notes                                 |
| ---------------- | ------------- | ------------------------------------- |
| `kind`           | literal       | `"document"`                          |
| `title`          | string        | Document title                        |
| `url`            | string        | Web URL of source                     |
| `archived_url`   | string        | Web Archive snapshot                  |
| `file_path`      | string        | Vault-relative path under `assets/`   |
| `published_date` | EDTF date     | When the source was published         |
| `source`         | string        | Publisher, outlet, journal, or author |
| `tags`           | list[string]  | Thematic labels                       |
| `description`    | markdown body | Notes and excerpts                    |

A document can be a URL only, a local file only, or both simultaneously. **Attaching a local file copies it into the vault's `assets/` folder** and stores a vault-relative path — a vault must remain self-contained and movable. (Reference-in-place is a possible later power-user option.)

**Document vs Event — the boundary rule:** _the artifact is a Document; the happening is an Event._ "The ChatGPT launch" is an Event; the launch blog post is a Document. A paper is a Document; its publication is an Event. When both matter, create both and link them (`supports` or `mentions`). Documents do not appear on the timeline by default; a view toggle can plot them by `published_date`.

### 5.3 Entity

A real-world actor or institution involved in events.

| Field         | Type          | Notes                                                                                          |
| ------------- | ------------- | ---------------------------------------------------------------------------------------------- |
| `kind`        | literal       | `"entity"`                                                                                     |
| `name`        | string        | Full name                                                                                      |
| `aliases`     | list[string]  | Alternate names, abbreviations, transliterations (e.g. "INC", "Congress") — indexed for search |
| `type`        | enum          | `person`, `org`, `place`, `product`, `party`, `institution`                                    |
| `description` | markdown body | Background notes                                                                               |
| `tags`        | list[string]  | Thematic labels                                                                                |

Aliases prevent duplicate entities and dead searches when organisations rename, split, or merge, and when names have multiple spellings. The renames/splits/mergers themselves are modeled as Events (see §14).

### 5.4 Concept

An idea, theme, or abstract force that shapes events.

| Field         | Type          | Notes                    |
| ------------- | ------------- | ------------------------ |
| `kind`        | literal       | `"concept"`              |
| `name`        | string        | Concept name             |
| `description` | markdown body | Explanation and examples |
| `tags`        | list[string]  | Thematic labels          |

**Tag vs Concept — the boundary rule:** a **tag** is a label with no identity — no file, no description, no edges. A **concept** is a node you can attach evidence and links to. _Promote a tag to a concept the moment you want to say something about it._

### 5.5 Claim _(new in v0.3)_

A falsifiable assertion under investigation — the unit of contested interpretation.

| Field         | Type          | Notes                                                              |
| ------------- | ------------- | ------------------------------------------------------------------ |
| `kind`        | literal       | `"claim"`                                                          |
| `statement`   | string        | The assertion, phrased so evidence could support or contradict it  |
| `status`      | enum          | `open`, `supported`, `contested`, `refuted` — your current verdict |
| `description` | markdown body | Analysis: the state of evidence, key arguments each way            |
| `tags`        | list[string]  | Thematic labels                                                    |

Examples: _"Demonetization significantly reduced black-money circulation."_ · _"Scaling laws, not architectural novelty, drove LLM progress 2020–2024."_

Claims are what Documents `support` and `contradict`; a Claim `concerns` the Events, Entities, or Concepts it is about. The claim's body holds your running assessment; its `status` summarises it.

**Claim vs rich edge — the boundary rule:** use an annotated `causes`/`influences` edge (with note, confidence, sources) for your own working interpretation. **Promote it to a Claim when the assertion itself becomes an object of study** — when multiple sources argue about it and you want to track support and contradiction explicitly. The edge is your margin note; the Claim is a case file.

### 5.6 Link (Typed, Annotated Edge)

A directional, typed relationship between two nodes. Links are the core reasoning layer — and in v0.3 they carry evidence, not just type.

**Relations (canonical directions).** Each relation is stored in exactly one direction; the UI renders the inverse label on the other side. Storing both directions of the same fact is a validation error.

| Relation      | Canonical direction              | Inverse label (display only) | Example                                                |
| ------------- | -------------------------------- | ---------------------------- | ------------------------------------------------------ |
| `causes`      | Event → Event                    | caused by                    | "Demonetization causes banking liquidity crisis"       |
| `influences`  | Event / Concept → Event          | influenced by                | "Transformer architecture influences GPT-1 release"    |
| `supports`    | Document → Event / Claim         | supported by                 | "RBI bulletin supports liquidity-crisis event"         |
| `contradicts` | Document → Event / Claim         | contradicted by              | "Study contradicts official narrative"                 |
| `mentions`    | Document → Entity / Concept      | mentioned in                 | "Article mentions a political leader"                  |
| `involves`    | Event → Entity                   | involved in                  | "2019 elections involve BJP, INC"                      |
| `part_of`     | Event → Event                    | contains                     | "Chandrayaan-3 landing is part of ISRO Moon programme" |
| `responds_to` | Event / Document → Event         | responded to by              | "RBI policy responds to inflation spike"               |
| `concerns`    | Claim → Event / Entity / Concept | subject of                   | "Black-money claim concerns demonetization"            |
| `related_to`  | Any ↔ Any (symmetric)            | related to                   | Generic fallback                                       |

**Edge metadata (all optional, all encouraged on interpretive edges):**

| Field        | Type     | Notes                                                                                                          |
| ------------ | -------- | -------------------------------------------------------------------------------------------------------------- |
| `note`       | string   | Your reasoning: _why_ you believe this connection holds                                                        |
| `confidence` | enum     | `established`, `likely`, `disputed`, `speculative` — rendered as edge styling                                  |
| `sources`    | list[id] | Document IDs supporting _this edge_ (distinct from documents linked to either node)                            |
| `role`       | string   | On `involves` only: the capacity in which the entity participated (e.g. "Prime Minister", "opposition leader") |

Edge metadata is what makes Core Promise #3 real — and it future-proofs the post-v1 AI layer: machine-suggested links arrive as `speculative` for the user to confirm or reject.

---

## 6. Temporal Model _(new in v0.3)_

Chronos must represent 2600 BC and 2025-06-11 in the same vault. Bare ISO dates cannot. Chronos adopts a subset of **EDTF** (Extended Date/Time Format — the Library of Congress standard, ISO 8601-2) as its date syntax:

| Form       | Example                 | Meaning                                         |
| ---------- | ----------------------- | ----------------------------------------------- |
| Day        | `1947-08-15`            | Exact day                                       |
| Month      | `1991-07`               | Known to the month                              |
| Year       | `1962`                  | Known to the year                               |
| Decade     | `194X`                  | "The 1940s"                                     |
| Century    | `19XX`                  | "The 1900s"                                     |
| BCE year   | `-2599`                 | 2600 BC (astronomical numbering: year 0 = 1 BC) |
| Circa      | `1947-08~`              | Approximately August 1947                       |
| Range      | `1975-06-25/1977-03-21` | The Emergency                                   |
| Open range | `2022-02-24/..`         | Ongoing                                         |

Rules:

- **Users never hand-write astronomical years.** Forms accept "2600 BC" / "2600 BCE" and serialize to `-2599`; the UI always displays "2600 BC".
- **Precision is data.** Every date carries its precision (day / month / year / decade / century). The timeline renders a century-precision event as a fuzzy band, not a false-confidence point.
- **Sorting is numeric, never lexicographic.** The index stores a derived signed integer `sort_key` (days from epoch; midpoint for low-precision dates, plus a span) so BCE dates order correctly and range queries are cheap.
- The EDTF `?` (uncertain) qualifier is reserved for post-v1; `~` (approximate) ships in v1.

---

## 7. Object Model Diagram

```
[Document]──supports──►[Event]──causes──►[Event]
     │                    │    (note, confidence,  │
 (url / file          involves     sources)     involves
  in assets/)             │                        │ (role)
     │                 [Entity]                 [Entity]
     │
     ├──mentions──►[Concept]
     │
     └──contradicts──►[Claim]──concerns──►[Event] / [Entity] / [Concept]
```

Every arrow has a named type and an optional annotation (note, confidence, sources). Every node that exists in time has an EDTF date. Every document has a source (URL, file, or both).

---

## 8. Storage Architecture

### 8.1 Philosophy: Content in Files, Structure in Database

Chronos uses a hybrid local storage model:

- Markdown plus YAML frontmatter is the source of truth for all content.
- SQLite (`index.db`) is the query and graph engine, rebuilt from the vault on demand.
- The database is a cache. The files are permanent.

This guarantees:

- Human-readable notes that outlive the application.
- Full-text search via SQLite FTS.
- Typed link queries via SQL joins.
- Git-compatibility for versioning the entire vault. (Practical guidance ships with the docs: large PDFs in `assets/` belong in `.gitignore` or git-lfs.)

The vault carries a **`schema_version`** in `.vault/config.yaml`. The frontmatter schema _will_ evolve after real data accumulates; versioned vaults make migrations deterministic instead of archaeological.

### 8.2 Vault Layout

```
vault/
├── events/
│   ├── attention-is-all-you-need-published.md
│   └── chatgpt-launch.md
├── documents/
│   └── attention-is-all-you-need-paper.md
├── entities/
│   └── openai.md
├── concepts/
│   └── transformer-architecture.md
├── claims/
│   └── scaling-drove-llm-progress.md
├── assets/
│   └── (PDFs, images — copied in on attach)
└── .vault/
    ├── config.yaml     ← schema_version, vault settings
    └── index.db        ← SQLite cache: nodes, links, FTS (fully rebuildable)
```

Filenames are slugs without date prefixes: the date lives in frontmatter (the single source of truth), and the filename is the node's identity (§8.5). Note the corrected examples: the ChatGPT _launch_ is an event; the "Attention Is All You Need" _paper_ is a document, distinct from its _publication_ event.

### 8.3 Frontmatter Schema (Validated)

```yaml
---
kind: event
title: "Attention Is All You Need — Paper Published"
date: 2017-06-12
tags: [ai, nlp]
entities: [google-brain, ashish-vaswani]
concepts: [transformer-architecture, self-attention]
links:
  - to: gpt-1-release
    relation: causes
    confidence: likely
    note: "Direct architectural lineage; GPT-1 builds on the transformer."
    sources: [gpt-1-paper]
  - to: attention-is-all-you-need-paper
    relation: related_to
---
```

No `id` field: the filename stem _is_ the ID. Edge metadata fields are optional — a bare `{to, relation}` link remains valid.

### 8.4 SQLite Schema (Overview)

```sql
CREATE TABLE nodes (
    id            TEXT PRIMARY KEY,   -- filename stem (slug)
    kind          TEXT NOT NULL,      -- event|document|entity|concept|claim
    title         TEXT NOT NULL,
    date_raw      TEXT,               -- EDTF string as written
    sort_key      INTEGER,            -- signed days-from-epoch (midpoint)
    sort_key_end  INTEGER,            -- range end; NULL for points
    precision     TEXT,               -- day|month|year|decade|century
    circa         INTEGER DEFAULT 0,
    tags          TEXT,               -- JSON array
    file_path     TEXT NOT NULL,
    mtime         INTEGER             -- for incremental reindex
);

CREATE TABLE links (
    id          INTEGER PRIMARY KEY,
    from_id     TEXT NOT NULL,
    to_id       TEXT NOT NULL,
    relation    TEXT NOT NULL,
    role        TEXT,
    confidence  TEXT,
    note        TEXT,
    sources     TEXT                  -- JSON array of document IDs
);

CREATE VIRTUAL TABLE node_fts USING fts5(
    id UNINDEXED, title, body, tags, aliases
);
```

The index now actually supports the features around it: range columns for the timeline, a numeric sort key for BCE ordering, and a metadata-bearing links table.

### 8.5 Identity, Renames, and Validation

- **Slug IDs.** A node's ID is its filename stem. Frontmatter link targets stay human-readable (`to: chatgpt-launch`, not `to: evt_047`).
- **Renames are refactors.** Renaming a file rewrites all inbound references across the vault (the Obsidian model). The app mediates renames; a CLI `chronos rename` can serve hand-editors later.
- **Validation runs at write time _and_ index time.** The app validates on every save — but a files-as-truth vault will also be edited by hand in other tools, so the indexer re-validates everything it reads.
- **Problems panel, not silent failure.** Schema violations, invalid EDTF dates, dangling link targets, and duplicate-direction edges appear in a Problems view with file locations. A broken file is indexed as far as possible and flagged — never silently dropped, never a startup crash.
- **File watcher.** External edits made while the app is open are picked up automatically and re-indexed incrementally.

---

## 9. Application Architecture

### 9.1 Technology Stack

Chronos is a Tauri-based desktop application with a Rust backend, a React + TypeScript (Vite) frontend, and a local SQLite database.

- **Backend: Rust** — vault parsing, schema validation, EDTF handling, graph operations, search indexing. Boring, proven crates: `serde_yaml`, `rusqlite`, `notify`.
- **Shell: Tauri** — cross-platform desktop shell embedding a single webview; significantly lighter than Electron.
- **Frontend: React + TypeScript** — timeline, graph, detail panels; UI state only.
- **Database: SQLite** — embedded index for nodes, links, and FTS.

**Solo-dev sequencing note:** the stack's risk is not Rust itself but Rust _scope creep_. The Rust layer stays deliberately thin in v1 — parse, validate, index, query — with minimal async machinery.

### 9.2 Architectural Boundaries

- **Rust layer** — owns all file I/O and the index; exposes a small, typed command surface to the frontend. v1 target is roughly eight commands: `list_nodes`, `get_node`, `upsert_node`, `delete_node`, `query_timeline(range, filters)`, `local_graph(id, depth)`, `search(query)`, `reindex`.
- **React layer** — renders timeline, local graph, detail sidebars, search/filter panels; holds only UI state; uses virtualisation and incremental rendering for large datasets.
- **Separation of concerns** — the frontend never touches files; the backend never knows about layout or component state.

---

## 10. Core Workflows (v1)

### 10.1 Capture

- Create an Event (title, EDTF date or range, description, tags).
- Create a Document (title, URL and/or attached file, published date, source) — attached files are copied into the vault.
- Create Entities (with aliases) and Concepts; tag events with them.
- Record a Claim when an assertion becomes worth tracking against evidence.

### 10.2 Explore by Timeline

- View events on a horizontal, zoomable timeline that stays legible from century scale to day scale: zoom-adaptive bucketing, cluster pills for dense regions, fuzzy bands for low-precision and circa dates.
- Filter by tag, entity, concept, or date range.
- **Save any filter combination as a named Lens** ("Emergency era", "Space race", "RBI decisions") and switch lenses in one click — the answer to high-dimensional vaults.
- Click any event to open a side panel showing linked documents, events, claims, concepts, and entities.

### 10.3 Trace Causality ("Why?" Work)

- From any event, draw typed edges to other nodes — with a note, a confidence level, and supporting documents on the edge itself.
- View a local graph around any node: upstream causes, downstream effects, related concepts and entities, supporting and contradicting documents.
- Where a causal story is contested, promote it to a Claim and accumulate `supports` / `contradicts` evidence against it; track your verdict in its `status`.

---

## 11. v1 Scope — Dogfood-Gated Milestones

v1 is sequenced as four milestones, each gated on _real use with real data_ — the earliest possible detector of schema mistakes and the antidote to solo-project drift. There is no calendar deadline; the gates are the schedule.

### M0 — Skeleton

Vault parsing → SQLite index → plain list + detail views → create/edit forms for Events and Documents. No timeline, no graph.
**Gate:** 50 real events of one domain entered; the vault already beats a folder of notes.

### M1 — Time

Timeline view with zoom-adaptive clustering, EDTF rendering (BCE, circa, fuzzy precision), filters. Built against a synthetic 5,000-event test vault including BCE data — the timeline is v1's technical spike, attempted _before_ polish elsewhere.
**Gate:** 200+ real events across two domains (one ancient, one modern); the timeline stays legible at every zoom level.

### M2 — Reasoning

Typed link creation UI with edge metadata (note / confidence / sources / role), Claims (create, link, status), local graph view.
**Gate:** one real "why?" question answered end-to-end — at least two causal hops with sources visible. _This gate is the definition of v1-done: Chronos works when it answers a why-question with receipts._

### M3 — Retrieval & Polish

Full-text search (titles, bodies, tags, aliases), Lenses (saved views), Problems panel, file watcher, one polished theme.

### Included in v1 (across M0–M3)

- Create, edit, delete: Events, Documents, Entities, Concepts, Claims.
- EDTF dates with BCE, circa, decade/century precision; numeric sort keys.
- Slug IDs with app-managed rename refactoring.
- YAML frontmatter validation at write time and index time; Problems panel.
- SQLite index built on startup, updated incrementally, file-watcher aware.
- Timeline with zoom-adaptive clustering and precision-aware rendering.
- Local graph view per node; typed, annotated link creation.
- Lenses: named, saved filter-sets.
- URL attachment; local file attachment (PDF, Markdown) with copy-into-vault.
- Full-text search including entity aliases.
- One theme.

### Excluded from v1

- AI-powered entity extraction or auto-linking.
- Cloud sync or account system.
- Collaboration or multi-user vaults.
- Import from Obsidian, Zotero, Roam, or other tools.
- Mobile or tablet apps.
- Citation manager features.
- Plugin or extension system.
- Browser web clipper extension.
- HTML-clip attachments (PDF/Markdown/URL first).
- Second theme (dark + light both = v1.x).
- EDTF `?` (uncertain) qualifier.

---

## 12. Design Principles

| Principle                        | Meaning                                                                                                                       |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Local-first                      | Fast, offline, user-controlled. No cloud dependency for core functionality.                                                   |
| Files outlive the app            | Markdown and YAML remain useful even if Chronos disappears.                                                                   |
| Evidence before interpretation   | Every claim and every interpretive edge can link back to documents.                                                           |
| Chronology as a first-class axis | Time is a primary view dimension — at every scale from millennia to days.                                                     |
| Typed, annotated relationships   | Every link carries a meaningful relation type; interpretive links carry reasoning, confidence, and sources.                   |
| Progressive complexity           | Simple entry for beginners; deep graph tools for power users.                                                                 |
| No AI as a crutch                | The app must be fully usable without LLMs. AI is an add-on, not a foundation.                                                 |
| Performance is a feature         | Budgets, not vibes: 10k-node vault reindexes in < 5 s; timeline pans at 60 fps; search returns in < 100 ms; cold start < 2 s; full-vault force graph stays interactive at ≥ 30 fps up to 10k nodes. |

---

## 13. Non-Goals

Chronos explicitly does **not** aim to be:

- A team collaboration suite.
- A Notion-like project manager or task system.
- A Zotero replacement or full citation manager.
- A generic mind-map toy or whiteboard app.
- A cloud-first SaaS product.
- An AI-dependent assistant.
- ~~A global graph visualiser~~ — **reversed in v0.4** (see §18 changelog). The Graph tab's primary surface is now a full-vault, physics-based (`d3-force`) topology view; `local_graph`/the Detail panel's mini-graph remain for scoped, depth-limited context and are not removed.

The product focuses narrowly on individual, temporal, source-grounded reasoning.

---

## 14. Modeling Cookbook (Seed) _(new in v0.3)_

The schema stays small because modeling questions are answered by _patterns_, not new fields. A full cookbook ships alongside v1, grown during dogfooding. Seed patterns:

1. **Offices & tenures** — a tenure is a range Event ("Indira Gandhi — first term as PM, 1966–1977") involving the person; per-event capacity goes in the `role` attribute on `involves` edges.
2. **Wars & long crises** — a parent range Event with child Events via `part_of`; the timeline collapses children into the parent at low zoom.
3. **Papers & product launches** — the artifact is a Document, the happening is an Event; create both, link them.
4. **Party splits, mergers, renames** — model as Events involving the org Entities; keep old names in `aliases`.
5. **Contested causality** — start with an annotated `causes` edge; promote to a Claim when the assertion itself becomes the object of study.
6. **Eras** — an era is a range Event (the Emergency) and/or a Lens (saved filter over its period and tags); use both freely.

---

## 15. Risks & Mitigations _(new in v0.3)_

| Risk                                                          | Mitigation                                                                                                                |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Timeline rendering complexity (6 orders of magnitude of zoom) | Treat as v1's technical spike: M1 prototyped against a synthetic 5,000-event vault with BCE data before polish elsewhere. |
| Rust learning curve → scope creep                             | Thin Rust layer, ~8 typed commands, boring crates, minimal async.                                                         |
| Schema churn after real data accumulates                      | Dogfood gates surface schema mistakes at 50 notes, not 5,000; `schema_version` + migrations make change survivable.       |
| Claim vs edge confusion                                       | One boundary rule (edge = margin note; Claim = case file), enforced by cookbook examples, not validation.                 |
| Solo-project drift (no deadline)                              | Milestone gates are usage gates: each phase ends with the author using the tool on real domains.                          |

---

## 16. Future Expansion (Post-v1)

- **AI layer** — automatic entity extraction from documents, link suggestions (arriving as `speculative` edges for confirmation), and graph-based question answering over timeline slices.
- **Web clipper** — browser extension to capture articles directly into the vault with URL and published date.
- **Optional sync** — end-to-end encrypted sync for multiple devices, under user control.
- **Import bridges** — one-way imports from Obsidian vaults, Zotero libraries, and structured JSON/CSV.
- **Publishing pipelines** — export a Lens (a named slice of the graph and timeline) as a static website or report.
- **Richer uncertainty** — EDTF `?` qualifier, date ranges with distinct start/end precision.
- **Knowledge evolution platform** — long-term public graph of how ideas evolve across science, history, and geopolitics, built on top of many Chronos vaults.

---

## 17. Inspiration and Reference Points

| Tool                                | What to Learn From                                                                              | What to Avoid                                                                         |
| ----------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Obsidian                            | Local-first vault, rename refactoring, plugin ecosystem energy.                                 | Atemporal, untyped graph; closed core plugins.                                        |
| **Aeon Timeline**                   | The closest existing product: timeline UX for historians/writers, date math, eras, BCE support. | Proprietary file format — the opposite of files-outlive-the-app; no open typed graph. |
| **Capacities**                      | Object-typed notes; proof users accept typed objects.                                           | No time axis, no typed edges, cloud-first.                                            |
| **Tana**                            | Supertags as live schema; typed fields with good UX.                                            | Cloud-first, closed format.                                                           |
| TimelineJS / Time.Graphics          | Clear timeline UX, zoomable horizontal layout.                                                  | No graph layer, no document attachment.                                               |
| Zotero                              | Strong source management and citation metadata.                                                 | Narrow scope, no temporal graph or event modeling.                                    |
| Neo4j / knowledge-graph tools       | Typed graph relationships and rich querying.                                                    | Infra-level complexity, not a personal research UX.                                   |
| Newsroom KG platforms               | Entity-centric news exploration across time.                                                    | Built for organizations, not individuals.                                             |
| Local-first research (Ink & Switch) | Principles for offline-first, user-owned data.                                                  | Over-focus on infra at the expense of UX.                                             |

**Why not an Obsidian plugin?** The most common question deserves a standing answer. A plugin would inherit distribution — and inherit Obsidian's ceilings: an atemporal, untyped link model; a closed core that plugins decorate but cannot change; and no room to make the timeline the primary surface. Chronos needs time as the _first-class axis_ and typed, annotated edges as the _native_ link model — both are architectural, not cosmetic. The hedge: a Chronos vault is plain Markdown + YAML, so Obsidian can open one today. Files stay portable; the app earns its place through the views, not lock-in.

---

## 18. Changelog — v0.2 → v0.3

**Added**

- §5.5 **Claim** as a sixth object type (statement, status, description), with the `concerns` relation and a claim-vs-edge boundary rule. _(Resolves the v0.2 inconsistency where "Claim" appeared in the relation table but was never defined.)_
- §5.6 **Edge metadata**: `note`, `confidence`, `sources` on any link; `role` on `involves`.
- §6 **Temporal model**: EDTF subset (BCE via astronomical years, circa, decade/century precision, open ranges), numeric `sort_key`, precision-aware rendering rules.
- §5.3 Entity `aliases` field, indexed for search.
- §8.5 Identity & validation: slug IDs (filename = ID), app-managed rename refactoring, index-time validation, **Problems panel**, file watcher.
- §10.2 / §11 **Lenses** (named saved filter-sets) promoted into v1.
- §11 **Dogfood-gated milestones M0–M3**, replacing the flat v1 list; "v1 done" defined as answering a real why-question with sources visible.
- §12 **Performance budgets** principle (reindex < 5 s @ 10k nodes; 60 fps timeline; search < 100 ms; cold start < 2 s).
- §14 **Modeling Cookbook** seed (tenures, wars, launches, party splits, contested causality, eras).
- §15 **Risks & mitigations** table.
- §17 Aeon Timeline, Capacities, Tana added to references; **"Why not an Obsidian plugin?"** paragraph.
- §8.1 `schema_version` in vault config; git guidance for large assets.

**Changed**

- All dates throughout the model are EDTF, not bare ISO (§5, §6).
- Link relations now have **one canonical direction each** with display-only inverse labels; storing both directions is a validation error (§5.6). _(Fixes the v0.2 `supports` vs `supported_by` contradiction.)_
- Filenames are slugs without date prefixes; the frontmatter `id` field is removed — the filename stem is the ID (§8.2, §8.3).
- File attachments **copy into** `assets/` with vault-relative paths (§5.2).
- SQLite sketch updated: range columns, `sort_key`, `precision`, link-metadata columns, FTS over aliases (§8.4).
- Event date invariant stated explicitly: point _or_ range, ranges may be open-ended (§5.1).
- Document/event boundary rule added; §8.2 example files corrected (the ChatGPT _launch_ was misfiled under `documents/` in v0.2).
- Tag vs Concept boundary rule added (§5.4).
- v1 trims: one theme (not two), HTML-clip attachments deferred (§11).
- Vision (§2) explicitly states domain-generality and the supported timescales.

**Removed**

- Unresolved `[cite:n]` / `[web:n]` citation markers throughout.
- Global all-nodes graph view — now an explicit permanent non-goal (§13).

---

## 18b. Changelog — v0.3 → v0.4 (2026-06-21)

**Changed**

- §13 **Reversed the global-graph non-goal.** The original reasoning ("decoration, not reasoning") didn't hold once the actual need was identified: a primary visual navigation surface for a technical user base, not a decorative add-on. Local-graph-only was found insufficient for vault-wide exploration during M2 dogfooding.
- §11 Removed "Global all-nodes graph view" from Excluded-from-v1.
- §12 Added an explicit perf budget for the full-vault force graph (≥ 30 fps @ 10k nodes).
- The Graph tab's full-vault view is physics-based (`d3-force`), not the deterministic radial layout used by `local_graph`'s consumers; `local_graph` itself is unchanged and continues to back the Detail panel's mini-graph.

---

This document represents the refined product vision for Chronos v0.4. All subsequent architecture, design, and engineering decisions should trace back to the principles, scope, and milestone gates defined here.
