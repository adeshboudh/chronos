# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Repository State

Chronos has a Cargo workspace with `crates/chronos-core` (domain crate), `crates/chronos-index` (SQLite index crate), `crates/chronos-devtools` (synthetic vault generator), and `src-tauri` (Tauri shell) — M0 + M1 Plan 1 complete. React + TypeScript frontend scaffolded in `src/`.

Two canonical documents, in order of authority:

1. `docs/chronos_vision.md` (v0.3) — product vision; all decisions trace back to it. When a decision changes the spec, update the doc and its changelog (§18).
2. `docs/chronos_system_design.md` (v0.1) — engineering design for all of v1: module map, data/index layers, the 14-command API contract, frontend architecture, testing strategy, milestone mapping (SD-12), and explicit deviations from the vision (SD-13). Implementation follows this doc; read it before writing any code.

## What Chronos Is

A local-first desktop app for building temporal knowledge maps: documents, articles, and papers anchored to events on a timeline, connected through typed causal/relational edges, with claims tracked against supporting and contradicting evidence. Domain-general (ancient history to current events), fully offline, single-user. Not a collaboration tool, project manager, or general notes app.

## Planned Architecture

**Stack:** Tauri shell · Rust backend · React + TypeScript (Vite) frontend · SQLite index.

Hard boundaries (vision §9):

- **Rust owns all file I/O and the index.** Exposes a small typed command surface — v1 target ~8 commands: `list_nodes`, `get_node`, `upsert_node`, `delete_node`, `query_timeline(range, filters)`, `local_graph(id, depth)`, `search(query)`, `reindex`.
- **React holds UI state only.** The frontend never touches files; the backend never knows about layout or component state.
- **Keep the Rust layer thin** (parse, validate, index, query; boring crates — `serde_yaml`, `rusqlite`, `notify`; minimal async). Rust scope creep is a named project risk (§15).

**Storage model (vision §8):** Markdown + YAML frontmatter files are the source of truth; SQLite (`index.db`) is a rebuildable cache, never authoritative. Vault layout: `events/`, `documents/`, `entities/`, `concepts/`, `claims/`, `assets/` (attached files are copied in; vault must stay self-contained), `.vault/` (`config.yaml` with `schema_version`, `index.db`).

## Core Object Model (vision §5, §8.5)

Five node kinds — `event`, `document`, `entity`, `concept`, `claim` — plus one edge type: typed, annotated links. Invariants validation must enforce:

- **Node ID = filename stem (slug).** No `id` field in frontmatter; link targets are human-readable slugs. Renames are refactors — rewrite all inbound references across the vault.
- **Event date invariant:** an event has either `date` or `start_date` (with optional `end_date`) — never both, never neither. Empty `end_date` on a range = ongoing.
- **One canonical direction per relation** (e.g. `causes`: Event→Event; `supports`/`contradicts`: Document→Event/Claim; `involves`: Event→Entity; `concerns`: Claim→Event/Entity/Concept). Inverse labels are display-only; storing both directions of the same fact is a validation error.
- **Edge metadata is optional:** `note`, `confidence` (`established`/`likely`/`disputed`/`speculative`), `sources` (document IDs); `role` only on `involves`. A bare `{to, relation}` link is valid.
- **Validation runs at write time and index time** — vaults get hand-edited in other tools. Broken files are indexed as far as possible and flagged in a Problems panel; never silently dropped, never a startup crash.

## Temporal Model (vision §6)

Dates are an EDTF subset (ISO 8601-2), not bare ISO: day/month/year precision, decade `194X`, century `19XX`, BCE via astronomical years (`-2599` = 2600 BC), circa `~`, ranges, open ranges (`2022-02-24/..`).

- Users never hand-write astronomical years — forms accept "2600 BC", UI displays "2600 BC", storage serializes `-2599`.
- Precision is data: timeline renders low-precision/circa dates as fuzzy bands, not false-confidence points.
- Sorting is numeric via derived signed `sort_key` (days from epoch; midpoint for low precision), never lexicographic — BCE must order correctly.
- EDTF `?` (uncertain) is post-v1; `~` (approximate) ships in v1.

## Modeling Boundary Rules (vision §5, §14)

- **Artifact = Document; happening = Event.** A paper is a Document; its publication is an Event. When both matter, create both and link them.
- **Tag vs Concept:** a tag is a label with no identity; promote to a Concept the moment you want to attach evidence or links to it.
- **Edge vs Claim:** an annotated `causes`/`influences` edge is your margin note; promote to a Claim when the assertion itself becomes the object of study.

## Scope Discipline

v1 is sequenced as dogfood-gated milestones with no calendar deadlines (vision §11): **M0** skeleton (parse → index → list/detail → CRUD forms) → **M1** timeline (the technical spike; built against a synthetic 5,000-event vault incl. BCE) → **M2** reasoning (typed link UI, claims, local graph) → **M3** retrieval & polish (FTS, lenses, Problems panel, file watcher).

Excluded from v1: AI features, cloud sync, collaboration, imports, mobile, citation management, plugins, web clipper, second theme. Permanent non-goal: a global all-nodes graph view — Chronos ships local graphs around a focus node only.

**Performance budgets (vision §12):** 10k-node vault reindexes < 5 s; timeline pans at 60 fps; search < 100 ms; cold start < 2 s.

## Commands

```bash
make test          # all Rust + frontend tests
make test-rust     # cargo test --lib (core + index + app, no Tauri display needed)
make test-frontend # vitest
make lint          # clippy -D warnings across all crates
make fmt           # cargo fmt
make check         # tsc --noEmit
make build         # regenerate bindings + vite build + cargo build
make bindings      # regenerate src/bindings.ts from Rust types
make dev           # run Tauri app (set CHRONOS_VAULT or uses XDG default)
make gen-vault     # generate 5k synthetic vault (uses CHRONOS_VAULT or /tmp/chronos-5k)
```
