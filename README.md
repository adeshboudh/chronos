# Chronos

**A local-first temporal knowledge graph for people who study complex topics through evidence, chronology, and causality.**

Map what happened, why it happened, and how you know — on a timeline you own.

---

## What It Is

Chronos is a desktop app for building temporal knowledge maps. You collect documents, anchor them to events on a timeline, connect events through typed causal edges, record claims, and trace why things happened — across any domain, entirely offline, with full ownership of your data.

Domain-general by design: Indian political history (1947–2025), the development of AI (1959–2025), ancient civilizations (2000 BC–present), or any domain where events, actors, evidence, and causality interact over time.

Not a collaboration tool. Not a project manager. Not a general notes app.

---

## Core Concepts

**Five node kinds:**

| Kind       | What it represents                                                        |
| ---------- | ------------------------------------------------------------------------- |
| `Event`    | Something that happened — point in time or date range                     |
| `Document` | A source artifact — paper, article, URL, attached file                    |
| `Entity`   | A person, org, place, party, or institution                               |
| `Concept`  | An idea or theme with attached evidence                                   |
| `Claim`    | An assertion under investigation (open / supported / contested / refuted) |

**One edge type:** typed, annotated links. `causes` is not `mentions`. Every edge carries relation, optional confidence level, notes, and source citations.

**Dates are EDTF:** day / month / year / decade / century precision, BCE via astronomical years, circa `~`, open ranges. The timeline renders low-precision dates as fuzzy bands, not false-confidence points.

---

## Stack

- **Tauri** desktop shell
- **Rust** backend — file I/O, SQLite index, all validation
- **React + TypeScript** (Vite) frontend — UI state only; never touches files directly
- **SQLite** index — rebuildable cache; Markdown + YAML frontmatter files are the source of truth

**Vault layout on disk:**

```
my-vault/
  events/
  documents/
  entities/
  concepts/
  claims/
  assets/          # attached files copied in; vault stays self-contained
  .vault/
    config.yaml    # schema_version
    index.db       # SQLite cache
```

---

## Getting Started

### Prerequisites

- [Rust](https://rustup.rs/) (stable)
- [Node.js](https://nodejs.org/) ≥ 18
- [Tauri prerequisites](https://tauri.app/v1/guides/getting-started/prerequisites) for your OS

### Run

```bash
# Install frontend deps
npm install

# Run dev app (opens vault picker on first launch)
make dev

# Or point at an existing vault
CHRONOS_VAULT=/path/to/vault make dev
```

### Sample Vaults

```bash
# 5,000-event synthetic vault (for timeline stress-testing, includes BCE dates)
make gen-vault

# Real India politics vault (97 nodes: 1947 independence → 2024 Modi third term)
make gen-india-vault
```

---

## Commands

```bash
make dev              # run Tauri app
make build            # full build (bindings + frontend + Rust)
make test             # all Rust + frontend tests
make test-rust        # cargo test --lib (no display needed)
make test-frontend    # vitest
make lint             # clippy -D warnings
make fmt              # cargo fmt
make check            # tsc --noEmit
make bindings         # regenerate src/bindings.ts from Rust types
make gen-vault        # 5k synthetic vault → CHRONOS_VAULT or /tmp/chronos-5k
make gen-india-vault  # India politics vault → CHRONOS_VAULT or /tmp/chronos-india
```

---

## Architecture

```
crates/
  chronos-core/     # domain types, EDTF parser, node model, validation
  chronos-index/    # SQLite index: upsert, query, reindex
  chronos-devtools/ # synthetic vault generator (CLI)
src-tauri/          # Tauri shell, Tauri commands, state management
src/                # React + TypeScript frontend
  api/              # hooks + client (tauri-specta generated bindings)
  components/       # EditModal, DatePicker, ProblemsPanel, ThemeToggle
  views/            # Timeline, Library, Detail, VaultPicker
  stores/           # Zustand UI state (ui.ts)
  timeline/         # viewport math, tick generation
```

**Hard boundaries:**

- Rust owns all file I/O and the index. Frontend never reads or writes files.
- React holds UI state only. Backend never knows about layout or component state.
- `~8 Tauri commands:` `list_nodes`, `get_node`, `upsert_node`, `delete_node`, `query_timeline`, `reindex`, `get_vault_info`, `open_vault`

---

## Milestones

| Milestone | Scope                                            | Status   |
| --------- | ------------------------------------------------ | -------- |
| M0        | Parse → index → list/detail → CRUD forms         | Complete |
| M1        | Timeline view, DOM chip overlay, synthetic vault | Complete |
| M2        | Typed link UI, claims, local graph               | Planned  |
| M3        | FTS, lenses, Problems panel, file watcher        | Planned  |

---

## Performance Budgets

- 10k-node vault reindex < 5 s
- Timeline pans at 60 fps
- Search < 100 ms
- Cold start < 2 s

---

## Non-Goals (v1)

AI features · cloud sync · collaboration · imports · mobile · citation management · plugins · web clipper · global all-nodes graph view

---

## License

TBD
