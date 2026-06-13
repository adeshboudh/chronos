# M0 Plan 3 — Tauri Shell + React Frontend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the M0 dogfood gate — a running Tauri app that opens a vault, lists nodes, shows a detail panel, and creates/edits Event and Document nodes through validated forms, on top of the existing `chronos-core` + `chronos-index` backend.

**Architecture:** Three thin layers stacked on the M0 backend. (1) `chronos-core`/`chronos-index` gain `specta::Type` derives and `Draft` input types so domain types cross the IPC boundary unchanged. (2) A new `src-tauri` crate wraps the seven M0 commands (`list_nodes`, `get_node`, `upsert_node`, `delete_node`, `reindex`, `attach_file`, `list_problems`) — pure wrappers, no domain logic (SD-2.3), generating `src/bindings.ts` via tauri-specta. (3) A React + TypeScript (Vite) frontend with TanStack Query server-state, Zustand UI-state, a Library list, a permanent Detail panel, and per-kind Event/Document forms with a live-validating `EdtfInput`.

**Tech Stack:** Rust · Tauri v2 · tauri-specta + specta v2 · rusqlite (existing) · React 18 · TypeScript · Vite · TanStack Query v5 · Zustand · Vitest + Testing Library.

---

## Scope

**In (SD-12, M0 row "Frontend shell" + M0 commands row):**
- `specta::Type` on all boundary types in core + index.
- `Draft` input types in core (all five kinds defined; Event + Document forms wired in UI).
- `src-tauri` crate: `error.rs`, `events.rs`, `commands.rs`, `main.rs`; seven commands; `bindings.ts` generation.
- React shell: app layout, Library view, Detail panel, EdtfInput, EventForm, DocumentForm, TanStack/Zustand wiring, `vault_changed` invalidation.

**Out (later milestones — do NOT build):**
- `rename_node`, `query_timeline`, `local_graph`, `search`, lens commands (M1–M3, SD-12).
- Timeline / Graph / Problems-panel-UI / Search-UI views (M1–M3).
- LinkEditor with edge metadata, Claims form (M2). M0 forms edit scalar fields + tags + date only; existing links round-trip untouched but are not edited in the UI yet.
- File watcher (`notify`) — write-through covers app edits in M0 (SD-13 #4).
- `index_progress` streaming UI (the `reindex` command may emit it; no UI consumes it in M0).

## Key Design Decisions

These resolve the architectural choices the tasks below assume. Locked here so implementers don't re-litigate them.

1. **specta on domain crates, not DTO mirrors.** Add `specta` (v2) as a workspace dep and derive `specta::Type` directly on the existing `chronos-core` and `chronos-index` public types. specta is a standalone type-reflection crate, not Tauri — it does not violate SD-2.3 ("no SQLite, no Tauri" in core). DTO mirror structs in `src-tauri` were rejected: they duplicate every field and drift. Record as decision **D8** in the design doc's register.

2. **`NodeDetail` is assembled in the shell, not stored.** The index never holds the markdown body (it is FTS-only). `get_node`/`upsert_node` return a `NodeDetail` built in `src-tauri` from two sources: the parsed file (frontmatter fields + body, via `Vault::read_node`) and the index `NodeRecord` (resolved inbound/outbound links + problems, via `Index::get_node`). One assembly helper, used by both commands.

3. **`incremental` is the write-through path.** After every mutating command writes file(s), the shell calls `Index::incremental(&vault)` (it re-scans by mtime, sub-ms for small vaults) before emitting events and returning. No separate single-node index call — one code path, no drift (matches the doc comment already on `incremental`).

4. **`dry_run` validates single-file rules only.** `upsert_node(draft, dry_run=true)` builds the `Node`, runs `validate_node` (core, single-file: `E_FIELD`/`E_EDTF`/`E_DATE_INVARIANT`/`E_RELATION_KIND`/`E_KIND`), and returns the would-be `NodeDetail` with `problems` populated — **without writing**. Cross-file problems (`E_LINK_DANGLING`, `E_DUP_DIRECTION`, `E_SLUG_DUP`) are not computed in dry-run; they surface in the problems table after a real write. This is exactly what live form preview needs (EDTF chip + field errors). Note it in the `upsert_node` doc comment.

5. **Slug assignment lives in the shell.** Core exposes `slugify` + `dedupe` (existing) and `Draft::into_node(id)`. `upsert_node` computes the id: if `draft.id` is `Some`, reuse it (edit path); else `dedupe(slugify(title), &existing_ids)` where `existing_ids` comes from `vault.scan()`. Slug uniqueness is vault-global (SD-5.6).

6. **Tauri v2 + a single managed state.** `VaultHandle { vault: Mutex<Vault>, index: Mutex<Index>, app: AppHandle }`. The `Mutex` over `Vault` is the SD-5.5 write mutex. M0 opens a hardcoded/dev vault path from an env var (`CHRONOS_VAULT`) or a default under the OS data dir; a vault-picker dialog is post-M0 polish, not a gate.

## File Structure

```
Cargo.toml                       # MODIFY: add specta workspace dep; add src-tauri to members
crates/chronos-core/
  Cargo.toml                     # MODIFY: add specta dep
  src/model.rs                   # MODIFY: derive specta::Type; add Draft types + into_node
  src/edtf.rs                    # MODIFY: derive specta::Type on Edtf/Precision/DateInput
  src/problem.rs                 # MODIFY: derive specta::Type on Problem/ProblemCode/Severity
crates/chronos-index/
  Cargo.toml                     # MODIFY: add specta dep
  src/queries.rs                 # MODIFY: derive specta::Type on NodeSummary/NodeRecord/ResolvedLink/Page/Filters
  src/indexer.rs                 # MODIFY: derive specta::Type on IndexReport
src-tauri/
  Cargo.toml                     # CREATE
  build.rs                       # CREATE (tauri build)
  tauri.conf.json                # CREATE
  src/main.rs                    # CREATE: builder, VaultHandle, bindings export
  src/error.rs                   # CREATE: ApiError (SD-7.3)
  src/dto.rs                     # CREATE: NodeDetail, DeleteReport + assemble helper
  src/events.rs                  # CREATE: event payloads + emit helpers
  src/commands.rs                # CREATE: 7 #[tauri::command] wrappers
src/                             # React frontend
  bindings.ts                    # GENERATED by tauri-specta — do not edit
  main.tsx                       # CREATE: React root, QueryClient, Tauri event bridge
  App.tsx                        # CREATE: shell layout (toolbar + main + Detail panel)
  stores/ui.ts                   # CREATE: Zustand (view, selectedId, draft)
  api/client.ts                  # CREATE: typed invoke wrappers re-exporting bindings
  api/hooks.ts                   # CREATE: TanStack Query hooks + invalidation map
  api/keys.ts                    # CREATE: query key factory
  components/EdtfInput.tsx       # CREATE: debounced dry_run preview chip
  components/EdtfInput.test.tsx  # CREATE: vitest
  views/Library.tsx             # CREATE: filterable node list
  views/Detail.tsx              # CREATE: detail panel (read) + edit toggle
  forms/EventForm.tsx           # CREATE
  forms/DocumentForm.tsx        # CREATE
  forms/fields.tsx              # CREATE: shared TagsInput, TextField
package.json                     # CREATE
vite.config.ts                   # CREATE
tsconfig.json                    # CREATE
index.html                       # CREATE
vitest.config.ts                 # CREATE
```

---

## Phase A — Domain crates cross the boundary

### Task A1: specta derives on `chronos-core`

**Files:**
- Modify: `Cargo.toml` (workspace), `crates/chronos-core/Cargo.toml`
- Modify: `crates/chronos-core/src/model.rs`, `src/edtf.rs`, `src/problem.rs`
- Test: `crates/chronos-core/src/lib.rs` (smoke test)

- [ ] **Step 1: Add the workspace dep**

In `Cargo.toml` `[workspace.dependencies]` add:

```toml
specta = { version = "2.0.0-rc.22", features = ["derive", "serde", "serde_json"] }
```

In `crates/chronos-core/Cargo.toml` `[dependencies]` add:

```toml
specta = { workspace = true }
```

- [ ] **Step 2: Write the failing smoke test**

Append to `crates/chronos-core/src/lib.rs`:

```rust
#[cfg(test)]
mod specta_smoke {
    use specta::Type;

    fn assert_type<T: Type>() {}

    #[test]
    fn boundary_types_implement_specta_type() {
        assert_type::<crate::Node>();
        assert_type::<crate::Link>();
        assert_type::<crate::EventDate>();
        assert_type::<crate::Edtf>();
        assert_type::<crate::Precision>();
        assert_type::<crate::Problem>();
        assert_type::<crate::ProblemCode>();
        assert_type::<crate::Severity>();
        assert_type::<crate::Relation>();
        assert_type::<crate::Confidence>();
        assert_type::<crate::Kind>();
    }
}
```

- [ ] **Step 3: Run it to confirm it fails**

Run: `cargo test -p chronos-core specta_smoke`
Expected: FAIL — `the trait bound 'Node: specta::Type' is not satisfied`.

- [ ] **Step 4: Add `specta::Type` to every boundary type**

In `model.rs`, `edtf.rs`, `problem.rs`, add `specta::Type` to the existing `#[derive(...)]` on each public type the test names (and their field types). For `Edtf` (which has private fields), the derive works on the struct; ensure no field type lacks `Type` (all are `String`/`i64`/`bool`/enums — fine). Example, for `Node`:

```rust
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub enum Node { /* unchanged */ }
```

Apply the same single-token addition to `Link`, `EventDate`, `Event`, `Document`, `Entity`, `Concept`, `Claim`, `Relation`, `Confidence`, `EntityType`, `ClaimStatus`, `Kind`, `Edtf`, `Precision`, `DateInput`, `Problem`, `ProblemCode`, `Severity`.

- [ ] **Step 5: Run the test to confirm it passes**

Run: `cargo test -p chronos-core specta_smoke`
Expected: PASS.

- [ ] **Step 6: Full suite + lint**

Run: `cargo test -p chronos-core && cargo clippy -p chronos-core --all-targets -- -D warnings`
Expected: all 65+ tests pass, no warnings.

- [ ] **Step 7: Commit**

```bash
git add Cargo.toml Cargo.lock crates/chronos-core
git commit -m "feat(core): derive specta::Type on boundary types"
```

### Task A2: `Draft` input types

**Files:**
- Modify: `crates/chronos-core/src/model.rs`
- Modify: `crates/chronos-core/src/lib.rs` (re-export)
- Test: `crates/chronos-core/src/model.rs` (`#[cfg(test)]`)

`Draft` mirrors `Node` but every kind's `id` is optional (the shell assigns it). `into_node(id)` finalizes a draft into a `Node` for validation/serialization. Links are carried verbatim (M0 forms don't edit them but must round-trip them).

- [ ] **Step 1: Write the failing test**

Add to `model.rs` tests module:

```rust
#[test]
fn draft_event_into_node_assigns_id_and_preserves_fields() {
    let d = Draft::Event(DraftEvent {
        id: None,
        title: "Fall of Rome".into(),
        date: EventDate::Point(crate::edtf::parse_input("476").unwrap()),
        tags: vec!["antiquity".into()],
        entities: vec![],
        concepts: vec![],
        links: vec![],
        body: "body text".into(),
    });
    assert_eq!(d.kind(), Kind::Event);
    let node = d.into_node("fall-of-rome".to_string());
    assert_eq!(node.id(), "fall-of-rome");
    assert_eq!(node.title(), "Fall of Rome");
    assert_eq!(node.body(), "body text");
    assert_eq!(node.kind(), Kind::Event);
}

#[test]
fn draft_carries_existing_id_for_edit() {
    let d = Draft::Document(DraftDocument::minimal_titled("paper", "A Paper"));
    let node = d.into_node("a-paper".to_string());
    assert_eq!(node.id(), "a-paper");
}
```

(If `DraftDocument::minimal_titled` is inconvenient, inline a full struct literal instead — keep the test concrete.)

- [ ] **Step 2: Run it to confirm it fails**

Run: `cargo test -p chronos-core draft_`
Expected: FAIL — `cannot find type 'Draft'`.

- [ ] **Step 3: Implement the Draft types**

Add to `model.rs`. Define a `DraftXxx` struct per kind mirroring the `Xxx` node struct but with `pub id: Option<Slug>`, and a `Draft` enum over them. Each `DraftXxx` field set matches its `Node` counterpart exactly (same names/types) so `into_node` is a 1:1 move. Derive `Serialize, Deserialize, specta::Type, Debug, Clone`.

```rust
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct DraftEvent {
    pub id: Option<Slug>,
    pub title: String,
    pub date: EventDate,
    #[serde(default)] pub tags: Vec<String>,
    #[serde(default)] pub entities: Vec<Slug>,
    #[serde(default)] pub concepts: Vec<Slug>,
    #[serde(default)] pub links: Vec<Link>,
    #[serde(default)] pub body: String,
}
// DraftDocument, DraftEntity, DraftConcept, DraftClaim follow each node struct field-for-field, id: Option<Slug>.

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Draft {
    Event(DraftEvent),
    Document(DraftDocument),
    Entity(DraftEntity),
    Concept(DraftConcept),
    Claim(DraftClaim),
}

impl Draft {
    pub fn kind(&self) -> Kind {
        match self {
            Draft::Event(_) => Kind::Event,
            Draft::Document(_) => Kind::Document,
            Draft::Entity(_) => Kind::Entity,
            Draft::Concept(_) => Kind::Concept,
            Draft::Claim(_) => Kind::Claim,
        }
    }

    /// Existing id on the draft, if this is an edit of a known node.
    pub fn existing_id(&self) -> Option<&str> {
        match self {
            Draft::Event(d) => d.id.as_deref(),
            Draft::Document(d) => d.id.as_deref(),
            Draft::Entity(d) => d.id.as_deref(),
            Draft::Concept(d) => d.id.as_deref(),
            Draft::Claim(d) => d.id.as_deref(),
        }
    }

    /// Title/name/statement used to derive a slug when no id exists.
    pub fn slug_source(&self) -> &str {
        match self {
            Draft::Event(d) => &d.title,
            Draft::Document(d) => &d.title,
            Draft::Entity(d) => &d.name,
            Draft::Concept(d) => &d.name,
            Draft::Claim(d) => &d.statement,
        }
    }

    pub fn into_node(self, id: Slug) -> Node {
        match self {
            Draft::Event(d) => Node::Event(Event {
                id, title: d.title, date: d.date, tags: d.tags,
                entities: d.entities, concepts: d.concepts, links: d.links, body: d.body,
            }),
            // ... one arm per kind, moving fields 1:1.
        }
    }
}
```

Match `slug_source` field names to the real node structs (`name` for Entity/Concept, `statement` for Claim — verify against SD-5.1). Re-export from `lib.rs`:

```rust
pub use model::{
    // existing ...
    Draft, DraftEvent, DraftDocument, DraftEntity, DraftConcept, DraftClaim,
};
```

- [ ] **Step 4: Run the test to confirm it passes**

Run: `cargo test -p chronos-core draft_`
Expected: PASS.

- [ ] **Step 5: Full suite + lint + commit**

```bash
cargo test -p chronos-core && cargo clippy -p chronos-core --all-targets -- -D warnings
git add crates/chronos-core
git commit -m "feat(core): Draft input types for upsert"
```

### Task A3: specta derives on `chronos-index`

**Files:**
- Modify: `crates/chronos-index/Cargo.toml`, `src/queries.rs`, `src/indexer.rs`
- Test: `crates/chronos-index/src/lib.rs` (smoke test)

- [ ] **Step 1: Add the dep + failing smoke test**

`crates/chronos-index/Cargo.toml` `[dependencies]`:

```toml
specta = { workspace = true }
```

Append to `crates/chronos-index/src/lib.rs`:

```rust
#[cfg(test)]
mod specta_smoke {
    use specta::Type;
    fn assert_type<T: Type>() {}
    #[test]
    fn query_types_implement_specta_type() {
        assert_type::<crate::NodeSummary>();
        assert_type::<crate::NodeRecord>();
        assert_type::<crate::ResolvedLink>();
        assert_type::<crate::Filters>();
        assert_type::<crate::IndexReport>();
        assert_type::<crate::Page<crate::NodeSummary>>();
    }
}
```

- [ ] **Step 2: Run it to confirm it fails**

Run: `cargo test -p chronos-index specta_smoke`
Expected: FAIL — `NodeSummary: specta::Type` not satisfied.

- [ ] **Step 3: Add the derives**

Add `specta::Type` to `NodeSummary`, `NodeRecord`, `ResolvedLink`, `Filters`, `Page<T>` (in `queries.rs`) and `IndexReport` (in `indexer.rs`). `Page<T>` is generic — `#[derive(specta::Type)]` supports generics; ensure `T` is used as a field type so the bound is inferred. `NodeSummary.meta: serde_json::Value` needs the `serde_json` feature on specta (already enabled in Task A1).

- [ ] **Step 4: Run + lint + commit**

```bash
cargo test -p chronos-index specta_smoke && cargo test -p chronos-index
cargo clippy -p chronos-index --all-targets -- -D warnings
git add Cargo.lock crates/chronos-index
git commit -m "feat(index): derive specta::Type on query types"
```

---

## Phase B — `src-tauri` command shell

### Task B1: Scaffold the crate

**Files:**
- Modify: `Cargo.toml` (workspace members)
- Create: `src-tauri/Cargo.toml`, `src-tauri/build.rs`, `src-tauri/tauri.conf.json`, `src-tauri/src/main.rs`

- [ ] **Step 1: Add to workspace members**

`Cargo.toml`:

```toml
members = ["crates/chronos-core", "crates/chronos-index", "src-tauri"]
```

- [ ] **Step 2: Create `src-tauri/Cargo.toml`**

```toml
[package]
name = "chronos-app"
version = "0.1.0"
edition = "2024"

[lib]
name = "chronos_app"
crate-type = ["staticlib", "cdylib", "rlib"]

[build-dependencies]
tauri-build = { version = "2", features = [] }

[dependencies]
chronos-core = { path = "../crates/chronos-core" }
chronos-index = { path = "../crates/chronos-index" }
tauri = { version = "2", features = [] }
tauri-plugin-dialog = "2"
tauri-plugin-opener = "2"
specta = { workspace = true }
specta-typescript = "0.0.7"
tauri-specta = { version = "2.0.0-rc.21", features = ["derive", "typescript"] }
serde = { workspace = true }
serde_json = { workspace = true }
thiserror = { workspace = true }

[dev-dependencies]
tempfile = "3"
```

> Pin `specta`/`tauri-specta`/`specta-typescript` to a mutually compatible set at implementation time (the rc versions move together). If `tauri-specta` cannot resolve, this is the SD-14.1 fallback trigger — STOP and report; the fallback is `ts-rs` + hand-wired invoke typing (D7).

- [ ] **Step 3: Create `src-tauri/build.rs`**

```rust
fn main() {
    tauri_build::build();
}
```

- [ ] **Step 4: Create `src-tauri/tauri.conf.json`**

```json
{
  "$schema": "https://schema.tauri.app/config/2",
  "productName": "Chronos",
  "version": "0.1.0",
  "identifier": "app.chronos.dev",
  "build": {
    "frontendDist": "../dist",
    "devUrl": "http://localhost:5173",
    "beforeDevCommand": "npm run dev",
    "beforeBuildCommand": "npm run build"
  },
  "app": {
    "windows": [{ "title": "Chronos", "width": 1280, "height": 800 }],
    "security": { "csp": "default-src 'self'" }
  },
  "bundle": { "active": true, "targets": "all", "icon": [] }
}
```

- [ ] **Step 5: Minimal `src-tauri/src/main.rs` that builds**

```rust
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod dto;
mod error;
mod events;
mod state;

fn main() {
    chronos_app_run();
}

// Real body filled in B5; stub so the crate compiles now.
fn chronos_app_run() {}
```

Create empty module files `state.rs`, `error.rs`, `events.rs`, `dto.rs`, `commands.rs` with a `// filled in later task` comment so `mod` resolves.

- [ ] **Step 6: Verify it compiles**

Run: `cargo build -p chronos-app`
Expected: builds (Tauri may pull a large dep tree on first build).

- [ ] **Step 7: Commit**

```bash
git add Cargo.toml Cargo.lock src-tauri
git commit -m "build(app): scaffold src-tauri crate"
```

### Task B2: Managed state + error type

**Files:**
- Create: `src-tauri/src/state.rs`, `src-tauri/src/error.rs`

- [ ] **Step 1: `state.rs` — VaultHandle**

```rust
use std::path::PathBuf;
use std::sync::Mutex;

use chronos_core::vault::Vault;
use chronos_index::Index;

/// Process-wide handle. The Vault mutex is the SD-5.5 write mutex.
pub struct VaultHandle {
    pub vault: Mutex<Vault>,
    pub index: Mutex<Index>,
}

impl VaultHandle {
    /// Open (or first-run init) the vault at `root`, open the index db under
    /// `.vault/index.db`, and run a full build so a fresh db matches disk.
    pub fn bootstrap(root: PathBuf) -> Result<VaultHandle, crate::error::ApiError> {
        let vault = Vault::init(&root)?;
        let db_path = root.join(".vault").join("index.db");
        let mut index = Index::open(&db_path)?;
        index.full_build(&vault)?;
        Ok(VaultHandle { vault: Mutex::new(vault), index: Mutex::new(index) })
    }
}
```

- [ ] **Step 2: `error.rs` — ApiError (SD-7.3)**

```rust
use chronos_core::Problem;

#[derive(Debug, serde::Serialize, specta::Type)]
#[serde(tag = "code", content = "data", rename_all = "snake_case")]
pub enum ApiError {
    Validation { problems: Vec<Problem> },
    NotFound { id: String },
    SlugConflict { id: String },
    Io { message: String },
    Index { message: String },
}

impl std::fmt::Display for ApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ApiError::Validation { problems } => write!(f, "validation failed ({} problems)", problems.len()),
            ApiError::NotFound { id } => write!(f, "not found: {id}"),
            ApiError::SlugConflict { id } => write!(f, "slug conflict: {id}"),
            ApiError::Io { message } => write!(f, "io error: {message}"),
            ApiError::Index { message } => write!(f, "index error: {message}"),
        }
    }
}
impl std::error::Error for ApiError {}

impl From<std::io::Error> for ApiError {
    fn from(e: std::io::Error) -> Self { ApiError::Io { message: e.to_string() } }
}
impl From<chronos_index::IndexError> for ApiError {
    fn from(e: chronos_index::IndexError) -> Self { ApiError::Index { message: e.to_string() } }
}
```

> If `IndexError` already wraps `io::Error`/`rusqlite::Error`, the two `From` impls may overlap at call sites — prefer mapping `IndexError` to `ApiError::Index` and bare `io::Error` to `ApiError::Io`. Adjust if the compiler flags ambiguity.

- [ ] **Step 3: Compile check + commit**

Run: `cargo build -p chronos-app`
Expected: builds.

```bash
git add src-tauri/src/state.rs src-tauri/src/error.rs
git commit -m "feat(app): managed state and ApiError"
```

### Task B3: NodeDetail DTO + assembly

**Files:**
- Create: `src-tauri/src/dto.rs`
- Test: `src-tauri/src/dto.rs` (`#[cfg(test)]`)

`NodeDetail` is the read/return shape (decision 2). `assemble` merges a parsed `Node` (frontmatter + body) with the index `NodeRecord` (resolved links + problems).

- [ ] **Step 1: Write the failing test**

```rust
#[cfg(test)]
mod tests {
    use super::*;
    use chronos_core::vault::Vault;
    use chronos_index::Index;

    fn fixture() -> (tempfile::TempDir, Vault, Index) {
        let dir = tempfile::tempdir().unwrap();
        let vault = Vault::init(dir.path()).unwrap();
        std::fs::write(
            dir.path().join("events/launch.md"),
            "---\nkind: event\ntitle: Launch\ndate: 2022-11-30\ntags: [ai]\n---\nbody here",
        ).unwrap();
        let mut index = Index::open(&dir.path().join(".vault/index.db")).unwrap();
        index.full_build(&vault).unwrap();
        (dir, vault, index)
    }

    #[test]
    fn assemble_merges_body_and_links() {
        let (_d, vault, index) = fixture();
        let detail = assemble(&vault, &index, "launch").unwrap().unwrap();
        assert_eq!(detail.id, "launch");
        assert_eq!(detail.kind, "event");
        assert_eq!(detail.body, "body here");
        assert!(detail.outbound.is_empty());
        assert!(detail.problems.is_empty());
    }

    #[test]
    fn assemble_unknown_id_is_none() {
        let (_d, vault, index) = fixture();
        assert!(assemble(&vault, &index, "nope").unwrap().is_none());
    }
}
```

- [ ] **Step 2: Run it to confirm it fails**

Run: `cargo test -p chronos-app assemble_`
Expected: FAIL — `assemble` / `NodeDetail` not found.

- [ ] **Step 3: Implement `dto.rs`**

```rust
use chronos_core::vault::Vault;
use chronos_core::{Node, Problem};
use chronos_index::{Index, NodeSummary, ResolvedLink};

use crate::error::ApiError;

#[derive(Debug, serde::Serialize, specta::Type)]
pub struct NodeDetail {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub body: String,
    /// Frontmatter as JSON (kind-specific fields) for the form to hydrate.
    pub frontmatter: serde_json::Value,
    pub entities: Vec<String>,
    pub concepts: Vec<String>,
    pub outbound: Vec<ResolvedLink>,
    pub inbound: Vec<ResolvedLink>,
    pub problems: Vec<Problem>,
}

#[derive(Debug, serde::Serialize, specta::Type)]
pub struct DeleteReport {
    pub id: String,
    /// Ids whose links now dangle because this node is gone.
    pub now_dangling: Vec<String>,
}

/// Merge parsed file (body + frontmatter) with the index record (links + problems).
pub fn assemble(vault: &Vault, index: &Index, id: &str) -> Result<Option<NodeDetail>, ApiError> {
    let record = match index.get_node(id)? {
        Some(r) => r,
        None => return Ok(None),
    };
    // Read the file for body + frontmatter. file_path is vault-relative.
    let entry = vault.scan()?.into_iter().find(|e| e.id == id)
        .ok_or_else(|| ApiError::NotFound { id: id.to_string() })?;
    let outcome = vault.read_node(&entry)?;
    let (body, frontmatter) = match &outcome.node {
        Some(node) => (node.body().to_string(), node_frontmatter_json(node)),
        None => (String::new(), serde_json::Value::Null),
    };
    let NodeSummary { id, kind, title, .. } = record.summary;
    Ok(Some(NodeDetail {
        id, kind, title, body, frontmatter,
        entities: record.entities,
        concepts: record.concepts,
        outbound: record.outbound,
        inbound: record.inbound,
        problems: record.problems,
    }))
}

/// Serialize a node's typed fields to JSON for the form (excludes body/id).
fn node_frontmatter_json(node: &Node) -> serde_json::Value {
    serde_json::to_value(node).unwrap_or(serde_json::Value::Null)
}
```

> `node_frontmatter_json` uses the `Node` serde representation. If that nests under a kind tag, the form reads `frontmatter` accordingly — keep it as the whole node value for M0; the form picks fields by name.

- [ ] **Step 4: Run the test to confirm it passes**

Run: `cargo test -p chronos-app assemble_`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src-tauri/src/dto.rs
git commit -m "feat(app): NodeDetail DTO and assembly helper"
```

### Task B4: Read commands

**Files:**
- Create: `src-tauri/src/commands.rs` (read half)
- Test: `src-tauri/src/commands.rs` (`#[cfg(test)]`, calling the inner functions directly, not through Tauri)

Each `#[tauri::command]` is a thin wrapper over an inner `*_impl(handle, ...)` function that takes `&VaultHandle` so it is unit-testable without a running app (SD-11.5).

- [ ] **Step 1: Write the failing test**

```rust
#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::VaultHandle;

    fn handle_with(files: &[(&str, &str)]) -> (tempfile::TempDir, VaultHandle) {
        let dir = tempfile::tempdir().unwrap();
        let h = VaultHandle::bootstrap(dir.path().to_path_buf()).unwrap();
        {
            let v = h.vault.lock().unwrap();
            for (rel, content) in files {
                std::fs::write(v.root().join(rel), content).unwrap();
            }
            h.index.lock().unwrap().full_build(&v).unwrap();
        }
        (dir, h)
    }

    #[test]
    fn list_nodes_returns_indexed_events() {
        let (_d, h) = handle_with(&[("events/a.md", "---\nkind: event\ntitle: A\ndate: 2000\n---\n")]);
        let page = list_nodes_impl(&h, Some("event".into()), None, None, None).unwrap();
        assert_eq!(page.total, 1);
        assert_eq!(page.items[0].id, "a");
    }

    #[test]
    fn get_node_unknown_is_not_found() {
        let (_d, h) = handle_with(&[]);
        let err = get_node_impl(&h, "ghost".into()).unwrap_err();
        assert!(matches!(err, crate::error::ApiError::NotFound { .. }));
    }
}
```

- [ ] **Step 2: Run it to confirm it fails**

Run: `cargo test -p chronos-app list_nodes_returns`
Expected: FAIL — `list_nodes_impl` not found.

- [ ] **Step 3: Implement the read commands**

```rust
use tauri::State;

use chronos_core::Problem;
use chronos_index::{Filters, IndexReport, NodeSummary, Page};

use crate::dto::{assemble, NodeDetail};
use crate::error::ApiError;
use crate::state::VaultHandle;

pub fn list_nodes_impl(
    h: &VaultHandle, kind: Option<String>, filters: Option<Filters>,
    limit: Option<u32>, offset: Option<u32>,
) -> Result<Page<NodeSummary>, ApiError> {
    let index = h.index.lock().unwrap();
    Ok(index.list_nodes(kind.as_deref(), filters.unwrap_or_default(), limit, offset)?)
}

pub fn get_node_impl(h: &VaultHandle, id: String) -> Result<NodeDetail, ApiError> {
    let vault = h.vault.lock().unwrap();
    let index = h.index.lock().unwrap();
    assemble(&vault, &index, &id)?.ok_or(ApiError::NotFound { id })
}

pub fn list_problems_impl(h: &VaultHandle) -> Result<Vec<Problem>, ApiError> {
    Ok(h.index.lock().unwrap().list_problems()?)
}

pub fn reindex_impl(h: &VaultHandle, full: bool) -> Result<IndexReport, ApiError> {
    let vault = h.vault.lock().unwrap();
    let mut index = h.index.lock().unwrap();
    let report = if full { index.full_build(&vault)? } else { index.incremental(&vault)? };
    Ok(report)
}

#[tauri::command]
#[specta::specta]
pub fn list_nodes(
    state: State<VaultHandle>, kind: Option<String>, filters: Option<Filters>,
    limit: Option<u32>, offset: Option<u32>,
) -> Result<Page<NodeSummary>, ApiError> {
    list_nodes_impl(&state, kind, filters, limit, offset)
}

#[tauri::command]
#[specta::specta]
pub fn get_node(state: State<VaultHandle>, id: String) -> Result<NodeDetail, ApiError> {
    get_node_impl(&state, id)
}

#[tauri::command]
#[specta::specta]
pub fn list_problems(state: State<VaultHandle>) -> Result<Vec<Problem>, ApiError> {
    list_problems_impl(&state)
}

#[tauri::command]
#[specta::specta]
pub fn reindex(state: State<VaultHandle>, full: bool) -> Result<IndexReport, ApiError> {
    reindex_impl(&state, full)
}
```

> Match `list_nodes` arg names/types to the real `Index::list_nodes` signature (verify `kind: Option<&str>`, `filters: Filters`, `limit/offset: Option<u32>` against `queries.rs:171`). Adjust the impl wrapper to convert.

- [ ] **Step 4: Run the tests to confirm they pass**

Run: `cargo test -p chronos-app`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src-tauri/src/commands.rs
git commit -m "feat(app): read commands (list/get/problems/reindex)"
```

### Task B5: Mutate commands + events + builder

**Files:**
- Modify: `src-tauri/src/commands.rs` (mutate half), `src-tauri/src/events.rs`, `src-tauri/src/main.rs`
- Test: `src-tauri/src/commands.rs`

Mutating flow (decision 3): write mutex → file write(s) → `incremental` → emit events → return fresh `NodeDetail`. Tests call the `*_impl` functions, which take an optional emitter so they run without a Tauri `AppHandle`.

- [ ] **Step 1: `events.rs` — payloads + a trait-object emitter**

```rust
#[derive(Clone, serde::Serialize, specta::Type, tauri_specta::Event)]
pub struct VaultChanged {
    pub changed: Vec<String>,
    pub removed: Vec<String>,
    pub source: String, // "app" | "external"
}

#[derive(Clone, serde::Serialize, specta::Type, tauri_specta::Event)]
pub struct ProblemsUpdated {
    pub error_count: u32,
    pub warning_count: u32,
}
```

In `main.rs`/`commands.rs`, emission goes through `AppHandle` when present. For testability, `*_impl` takes `emit: Option<&tauri::AppHandle>` and only emits when `Some`. (Tauri events require an `AppHandle`; tests pass `None`.)

- [ ] **Step 2: Write the failing test**

```rust
#[test]
fn upsert_creates_then_edits() {
    let (_d, h) = handle_with(&[]);
    let draft = chronos_core::Draft::Event(chronos_core::DraftEvent {
        id: None, title: "New Event".into(),
        date: chronos_core::EventDate::Point(chronos_core::parse_input("1999").unwrap()),
        tags: vec![], entities: vec![], concepts: vec![], links: vec![], body: "b".into(),
    });
    let detail = upsert_node_impl(&h, draft, false, None).unwrap();
    assert_eq!(detail.id, "new-event");
    assert!(detail.problems.is_empty());
    // file exists, index has it
    assert_eq!(list_nodes_impl(&h, None, None, None, None).unwrap().total, 1);
}

#[test]
fn upsert_dry_run_does_not_write() {
    let (_d, h) = handle_with(&[]);
    let draft = chronos_core::Draft::Event(chronos_core::DraftEvent {
        id: None, title: "Phantom".into(),
        date: chronos_core::EventDate::Point(chronos_core::parse_input("1999").unwrap()),
        tags: vec![], entities: vec![], concepts: vec![], links: vec![], body: String::new(),
    });
    let detail = upsert_node_impl(&h, draft, true, None).unwrap();
    assert_eq!(detail.id, "phantom");
    assert_eq!(list_nodes_impl(&h, None, None, None, None).unwrap().total, 0); // nothing written
}

#[test]
fn delete_removes_file_and_index_row() {
    let (_d, h) = handle_with(&[("events/x.md", "---\nkind: event\ntitle: X\ndate: 2000\n---\n")]);
    { let v = h.vault.lock().unwrap(); h.index.lock().unwrap().full_build(&v).unwrap(); }
    let report = delete_node_impl(&h, "x".into(), None).unwrap();
    assert_eq!(report.id, "x");
    assert_eq!(list_nodes_impl(&h, None, None, None, None).unwrap().total, 0);
}
```

- [ ] **Step 3: Run it to confirm it fails**

Run: `cargo test -p chronos-app upsert_creates`
Expected: FAIL — `upsert_node_impl` not found.

- [ ] **Step 4: Implement the mutate commands**

```rust
use chronos_core::{slugify, dedupe, validate::validate_node, Draft, Kind};

fn existing_ids(vault: &chronos_core::vault::Vault) -> Result<Vec<String>, ApiError> {
    Ok(vault.scan()?.into_iter().map(|e| e.id).collect())
}

pub fn upsert_node_impl(
    h: &VaultHandle, draft: Draft, dry_run: bool, emit: Option<&tauri::AppHandle>,
) -> Result<NodeDetail, ApiError> {
    let vault = h.vault.lock().unwrap();

    // 1. resolve id (decision 5)
    let id = match draft.existing_id() {
        Some(id) => id.to_string(),
        None => {
            let ids = existing_ids(&vault)?;
            dedupe(slugify(draft.slug_source()), &ids)
        }
    };
    let kind = draft.kind();
    let node = draft.into_node(id.clone());

    // 2. validate single-file rules (decision 4)
    let file_path = format!("{}/{}.md", kind.dir(), id);
    let problems = validate_node(&node, &file_path);
    let blocking = problems.iter().any(|p| p.severity == chronos_core::Severity::Error);

    if dry_run {
        // return the would-be detail without writing
        return Ok(NodeDetail {
            id: id.clone(), kind: kind.as_str().into(), title: node.title().into(),
            body: node.body().into(), frontmatter: serde_json::to_value(&node).unwrap_or_default(),
            entities: vec![], concepts: vec![], outbound: vec![], inbound: vec![], problems,
        });
    }
    if blocking {
        return Err(ApiError::Validation { problems });
    }

    // 3. write file, then write-through index (decision 3)
    vault.write_node(&node)?;
    let mut index = h.index.lock().unwrap();
    index.incremental(&vault)?;

    // 4. emit + return fresh detail
    let detail = assemble(&vault, &index, &id)?.ok_or(ApiError::NotFound { id: id.clone() })?;
    drop(index);
    if let Some(app) = emit {
        crate::events::emit_changed(app, vec![id.clone()], vec![], "app");
        crate::events::emit_problems(app, &h);
    }
    Ok(detail)
}

pub fn delete_node_impl(
    h: &VaultHandle, id: String, emit: Option<&tauri::AppHandle>,
) -> Result<crate::dto::DeleteReport, ApiError> {
    let vault = h.vault.lock().unwrap();
    // find kind from index before delete
    let record = h.index.lock().unwrap().get_node(&id)?
        .ok_or_else(|| ApiError::NotFound { id: id.clone() })?;
    let kind = Kind::from_str(&record.summary.kind).ok_or(ApiError::NotFound { id: id.clone() })?;
    let now_dangling: Vec<String> = record.inbound.iter().map(|l| l.other_id.clone()).collect();

    vault.delete_node(kind, &id)?;
    let mut index = h.index.lock().unwrap();
    index.incremental(&vault)?;
    drop(index);
    if let Some(app) = emit {
        crate::events::emit_changed(app, vec![], vec![id.clone()], "app");
        crate::events::emit_problems(app, h);
    }
    Ok(crate::dto::DeleteReport { id, now_dangling })
}

pub fn attach_file_impl(
    h: &VaultHandle, node_id: String, src_path: String, emit: Option<&tauri::AppHandle>,
) -> Result<NodeDetail, ApiError> {
    let vault = h.vault.lock().unwrap();
    // M0: copy into assets/, return refreshed detail. Wiring the relative path
    // into the Document's file_path field is the form's job on the next upsert.
    vault.attach_asset(std::path::Path::new(&src_path))?;
    let mut index = h.index.lock().unwrap();
    index.incremental(&vault)?;
    let detail = assemble(&vault, &index, &node_id)?.ok_or(ApiError::NotFound { id: node_id.clone() })?;
    drop(index);
    if let Some(app) = emit { crate::events::emit_changed(app, vec![node_id], vec![], "app"); }
    Ok(detail)
}
```

Add the `#[tauri::command] #[specta::specta]` wrappers (mirroring B4) that pull `State<VaultHandle>` and `AppHandle`, calling the `*_impl` with `Some(&app)`.

Add `events.rs` emit helpers:

```rust
use tauri_specta::Event as _;

pub fn emit_changed(app: &tauri::AppHandle, changed: Vec<String>, removed: Vec<String>, source: &str) {
    let _ = VaultChanged { changed, removed, source: source.into() }.emit(app);
}
pub fn emit_problems(app: &tauri::AppHandle, h: &crate::state::VaultHandle) {
    let problems = h.index.lock().unwrap().list_problems().unwrap_or_default();
    let errors = problems.iter().filter(|p| p.severity == chronos_core::Severity::Error).count() as u32;
    let warnings = problems.len() as u32 - errors;
    let _ = ProblemsUpdated { error_count: errors, warning_count: warnings }.emit(app);
}
```

- [ ] **Step 5: Run the tests to confirm they pass**

Run: `cargo test -p chronos-app`
Expected: PASS (upsert create/dry-run/delete + B4 reads).

- [ ] **Step 6: Wire the builder + bindings export in `main.rs`**

```rust
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod commands; mod dto; mod error; mod events; mod state;

use tauri_specta::{collect_commands, collect_events, Builder};

fn specta_builder() -> Builder {
    Builder::<tauri::Wry>::new()
        .commands(collect_commands![
            commands::list_nodes, commands::get_node, commands::list_problems,
            commands::reindex, commands::upsert_node, commands::delete_node,
            commands::attach_file,
        ])
        .events(collect_events![events::VaultChanged, events::ProblemsUpdated])
}

fn main() {
    let builder = specta_builder();

    #[cfg(debug_assertions)]
    builder
        .export(specta_typescript::Typescript::default(), "../src/bindings.ts")
        .expect("failed to export bindings.ts");

    let vault_root = std::env::var("CHRONOS_VAULT")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|_| dirs_next_data_dir().join("chronos-vault"));
    let handle = state::VaultHandle::bootstrap(vault_root).expect("vault bootstrap failed");

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(handle)
        .invoke_handler(builder.invoke_handler())
        .setup(move |app| { builder.mount_events(app); Ok(()) })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

fn dirs_next_data_dir() -> std::path::PathBuf {
    std::env::var("XDG_DATA_HOME").map(std::path::PathBuf::from)
        .unwrap_or_else(|_| std::path::PathBuf::from(std::env::var("HOME").unwrap_or(".".into())).join(".local/share"))
}
```

> The `builder` is moved into `.invoke_handler` and `.setup`; clone it before `export` or restructure so both the export and the runtime use it (tauri-specta's `Builder` is `Clone`). Verify the exact tauri-specta v2 API at implementation time — method names (`invoke_handler`, `mount_events`, `export`) are stable in rc but confirm.

- [ ] **Step 7: Build + generate bindings**

Run: `cargo build -p chronos-app`
Expected: builds; `src/bindings.ts` is written during a debug build/`cargo test` of the export path. If bindings export needs a dedicated trigger, add a `#[test] fn export_bindings()` that calls `specta_builder().export(...)`.

- [ ] **Step 8: Commit**

```bash
git add src-tauri/src
git commit -m "feat(app): mutate commands, events, builder, bindings export"
```

---

## Phase C — React frontend shell

### Task C1: Frontend scaffold

**Files:**
- Create: `package.json`, `vite.config.ts`, `vitest.config.ts`, `tsconfig.json`, `index.html`, `src/main.tsx`

- [ ] **Step 1: `package.json`**

```json
{
  "name": "chronos-frontend",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc && vite build",
    "test": "vitest run"
  },
  "dependencies": {
    "@tanstack/react-query": "^5.51.0",
    "@tauri-apps/api": "^2.0.0",
    "@tauri-apps/plugin-dialog": "^2.0.0",
    "react": "^18.3.0",
    "react-dom": "^18.3.0",
    "zustand": "^4.5.0"
  },
  "devDependencies": {
    "@testing-library/jest-dom": "^6.4.0",
    "@testing-library/react": "^16.0.0",
    "@testing-library/user-event": "^14.5.0",
    "@types/react": "^18.3.0",
    "@types/react-dom": "^18.3.0",
    "@vitejs/plugin-react": "^4.3.0",
    "jsdom": "^24.1.0",
    "typescript": "^5.5.0",
    "vite": "^5.4.0",
    "vitest": "^2.0.0"
  }
}
```

- [ ] **Step 2: `vite.config.ts`, `vitest.config.ts`, `tsconfig.json`, `index.html`**

`vite.config.ts`:
```ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({ plugins: [react()], clearScreen: false, server: { port: 5173, strictPort: true } });
```
`vitest.config.ts`:
```ts
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
export default defineConfig({ plugins: [react()], test: { environment: "jsdom", globals: true, setupFiles: ["./src/test-setup.ts"] } });
```
`src/test-setup.ts`:
```ts
import "@testing-library/jest-dom";
```
`tsconfig.json`:
```json
{
  "compilerOptions": {
    "target": "ES2020", "useDefineForClassFields": true, "lib": ["ES2020", "DOM", "DOM.Iterable"],
    "module": "ESNext", "skipLibCheck": true, "moduleResolution": "bundler",
    "resolveJsonModule": true, "isolatedModules": true, "noEmit": true, "jsx": "react-jsx",
    "strict": true, "noUnusedLocals": true, "noUnusedParameters": true
  },
  "include": ["src"]
}
```
`index.html`:
```html
<!doctype html>
<html lang="en"><head><meta charset="UTF-8" /><title>Chronos</title></head>
<body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>
```

- [ ] **Step 3: Install + verify build tooling**

Run: `npm install && npm run test -- --run` (no tests yet → "no test files" is acceptable; confirms vitest resolves).

- [ ] **Step 4: Commit**

```bash
git add package.json package-lock.json vite.config.ts vitest.config.ts tsconfig.json index.html src/main.tsx src/test-setup.ts
git commit -m "build(frontend): vite + react + vitest scaffold"
```

### Task C2: Stores, query keys, API client

**Files:**
- Create: `src/stores/ui.ts`, `src/api/keys.ts`, `src/api/client.ts`

- [ ] **Step 1: `src/stores/ui.ts` (Zustand)**

```ts
import { create } from "zustand";
export type View = "library";          // M0: library only; timeline/graph/problems land later
export type DraftMode = { kind: "event" | "document"; editingId: string | null } | null;

interface UiState {
  view: View;
  selectedId: string | null;
  draft: DraftMode;
  select: (id: string | null) => void;
  openCreate: (kind: "event" | "document") => void;
  openEdit: (kind: "event" | "document", id: string) => void;
  closeDraft: () => void;
}
export const useUi = create<UiState>((set) => ({
  view: "library",
  selectedId: null,
  draft: null,
  select: (id) => set({ selectedId: id, draft: null }),
  openCreate: (kind) => set({ draft: { kind, editingId: null } }),
  openEdit: (kind, id) => set({ draft: { kind, editingId: id }, selectedId: id }),
  closeDraft: () => set({ draft: null }),
}));
```

- [ ] **Step 2: `src/api/keys.ts`**

```ts
export const keys = {
  list: (kind?: string, filtersHash = "") => ["list", kind ?? "all", filtersHash] as const,
  node: (id: string) => ["node", id] as const,
  problems: () => ["problems"] as const,
};
```

- [ ] **Step 3: `src/api/client.ts` — re-export the generated bindings**

```ts
// bindings.ts is generated by tauri-specta (Task B5). It exports `commands` and `events`.
export { commands, events } from "../bindings";
export type * from "../bindings";
```

> If `bindings.ts` is not yet generated when writing this file, stub the `commands` object with the seven method names so the frontend type-checks; the real file overwrites it on the next backend build.

- [ ] **Step 4: Commit**

```bash
git add src/stores/ui.ts src/api/keys.ts src/api/client.ts
git commit -m "feat(frontend): zustand store, query keys, api client"
```

### Task C3: TanStack hooks + invalidation bridge

**Files:**
- Create: `src/api/hooks.ts`
- Modify: `src/main.tsx`

- [ ] **Step 1: `src/api/hooks.ts`**

```ts
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { commands } from "./client";
import { keys } from "./keys";

export function useListNodes(kind?: string) {
  return useQuery({ queryKey: keys.list(kind), queryFn: () => unwrap(commands.listNodes(kind ?? null, null, null, null)) });
}
export function useNode(id: string | null) {
  return useQuery({ queryKey: keys.node(id ?? ""), queryFn: () => unwrap(commands.getNode(id!)), enabled: !!id });
}
export function useProblems() {
  return useQuery({ queryKey: keys.problems(), queryFn: () => unwrap(commands.listProblems()) });
}
export function useUpsert() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { draft: any; dryRun: boolean }) => unwrap(commands.upsertNode(vars.draft, vars.dryRun)),
    onSuccess: (detail, vars) => { if (!vars.dryRun) { qc.setQueryData(keys.node(detail.id), detail); qc.invalidateQueries({ queryKey: ["list"] }); } },
  });
}
export function useDelete() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => unwrap(commands.deleteNode(id)),
    onSuccess: (report) => { qc.removeQueries({ queryKey: keys.node(report.id) }); qc.invalidateQueries({ queryKey: ["list"] }); },
  });
}
export function useReindex() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: () => unwrap(commands.reindex(false)), onSuccess: () => qc.invalidateQueries() });
}

// tauri-specta commands return Result<T, E> as { status: "ok", data } | { status: "error", error }
function unwrap<T>(p: Promise<{ status: "ok"; data: T } | { status: "error"; error: unknown }>): Promise<T> {
  return p.then((r) => { if (r.status === "ok") return r.data; throw r.error; });
}
```

> Confirm the tauri-specta result envelope shape against the generated `bindings.ts` and adjust `unwrap`. Some versions return `T` directly and throw on error — if so, drop `unwrap`.

- [ ] **Step 2: `src/main.tsx` — QueryClient + vault_changed bridge**

```tsx
import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { events } from "./api/client";
import { keys } from "./api/keys";
import App from "./App";

const qc = new QueryClient();

// SD-7.4: turn vault_changed into targeted invalidations.
events.vaultChanged.listen((e) => {
  for (const id of [...e.payload.changed, ...e.payload.removed]) qc.invalidateQueries({ queryKey: keys.node(id) });
  qc.invalidateQueries({ queryKey: ["list"] });
});
events.problemsUpdated.listen(() => qc.invalidateQueries({ queryKey: keys.problems() }));

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={qc}><App /></QueryClientProvider>
  </React.StrictMode>,
);
```

- [ ] **Step 3: Commit**

```bash
git add src/api/hooks.ts src/main.tsx
git commit -m "feat(frontend): query hooks and vault_changed invalidation"
```

### Task C4: EdtfInput (the one component with logic — TDD)

**Files:**
- Create: `src/components/EdtfInput.tsx`, `src/components/EdtfInput.test.tsx`

`EdtfInput` debounces a `dry_run` upsert and renders a preview chip from the returned EDTF + any `E_EDTF`/`E_DATE_INVARIANT` problem inline (SD-8.5). For M0 the component receives a `previewFn(raw) => Promise<{ display, problems }>` prop so it is testable without the backend; the form supplies the real `dry_run` call.

- [ ] **Step 1: Write the failing test**

```tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EdtfInput } from "./EdtfInput";

test("shows preview chip after typing a valid date", async () => {
  const previewFn = async (raw: string) =>
    raw === "2600 BC" ? { display: "2600 BC · year · -2599", problems: [] }
                       : { display: "", problems: [{ code: "E_EDTF", message: "bad date" }] };
  render(<EdtfInput value="" onChange={() => {}} previewFn={previewFn} debounceMs={0} />);
  await userEvent.type(screen.getByRole("textbox"), "2600 BC");
  expect(await screen.findByText(/2600 BC · year · -2599/)).toBeInTheDocument();
});

test("shows inline problem for an invalid date", async () => {
  const previewFn = async () => ({ display: "", problems: [{ code: "E_EDTF", message: "bad date" }] });
  render(<EdtfInput value="" onChange={() => {}} previewFn={previewFn} debounceMs={0} />);
  await userEvent.type(screen.getByRole("textbox"), "xyz");
  expect(await screen.findByText(/bad date/)).toBeInTheDocument();
});
```

- [ ] **Step 2: Run it to confirm it fails**

Run: `npm run test -- EdtfInput`
Expected: FAIL — cannot find `./EdtfInput`.

- [ ] **Step 3: Implement `EdtfInput.tsx`**

```tsx
import { useEffect, useRef, useState } from "react";

export interface EdtfPreview { display: string; problems: { code: string; message: string }[]; }
interface Props {
  value: string;
  onChange: (raw: string) => void;
  previewFn: (raw: string) => Promise<EdtfPreview>;
  debounceMs?: number;
}

export function EdtfInput({ value, onChange, previewFn, debounceMs = 250 }: Props) {
  const [preview, setPreview] = useState<EdtfPreview | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    if (!value) { setPreview(null); return; }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { previewFn(value).then(setPreview); }, debounceMs);
    return () => clearTimeout(timer.current);
  }, [value, debounceMs, previewFn]);

  return (
    <div className="edtf-input">
      <input type="text" value={value} placeholder="e.g. 15 Aug 1947, 2600 BC, 1940s"
             onChange={(e) => onChange(e.target.value)} />
      {preview?.display && <span className="chip">{preview.display}</span>}
      {preview?.problems.map((p, i) => <span key={i} className="error">{p.message}</span>)}
    </div>
  );
}
```

- [ ] **Step 4: Run the tests to confirm they pass**

Run: `npm run test -- EdtfInput`
Expected: PASS (both).

- [ ] **Step 5: Commit**

```bash
git add src/components/EdtfInput.tsx src/components/EdtfInput.test.tsx
git commit -m "feat(frontend): EdtfInput with debounced preview"
```

### Task C5: Library view + Detail panel + App shell

**Files:**
- Create: `src/views/Library.tsx`, `src/views/Detail.tsx`, `src/App.tsx`

- [ ] **Step 1: `src/views/Library.tsx`**

```tsx
import { useState } from "react";
import { useListNodes } from "../api/hooks";
import { useUi } from "../stores/ui";

export function Library() {
  const [kind, setKind] = useState<string | undefined>(undefined);
  const { data, isLoading } = useListNodes(kind);
  const select = useUi((s) => s.select);
  const selectedId = useUi((s) => s.selectedId);

  return (
    <div className="library">
      <div className="filter-bar">
        {["all", "event", "document", "entity", "concept", "claim"].map((k) => (
          <button key={k} className={(kind ?? "all") === k ? "active" : ""}
                  onClick={() => setKind(k === "all" ? undefined : k)}>{k}</button>
        ))}
      </div>
      {isLoading ? <p>Loading…</p> : (
        <ul>
          {data?.items.map((n) => (
            <li key={n.id} className={n.id === selectedId ? "selected" : ""} onClick={() => select(n.id)}>
              <span className={`kind-dot ${n.kind}`} />
              <span className="title">{n.title}</span>
              {n.date_raw && <span className="date">{n.date_raw}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
```

> The Library is a plain list for M0; the SD-8.2 "virtualized" requirement matters at 5k+ nodes (M1 synthetic vault). Adding `@tanstack/react-virtual` is a one-component swap then; not an M0 gate.

- [ ] **Step 2: `src/views/Detail.tsx`**

```tsx
import { useNode, useDelete } from "../api/hooks";
import { useUi } from "../stores/ui";
import { EventForm } from "../forms/EventForm";
import { DocumentForm } from "../forms/DocumentForm";

export function Detail() {
  const { selectedId, draft, openEdit, openCreate, closeDraft } = useUi();
  const { data: node } = useNode(draft?.editingId ?? selectedId);
  const del = useDelete();

  if (draft) {
    const Form = draft.kind === "event" ? EventForm : DocumentForm;
    return <Form editingDetail={draft.editingId ? node ?? null : null} onDone={closeDraft} />;
  }
  if (!node) {
    return (
      <div className="detail empty">
        <p>Select a node, or create one:</p>
        <button onClick={() => openCreate("event")}>New Event</button>
        <button onClick={() => openCreate("document")}>New Document</button>
      </div>
    );
  }
  return (
    <div className="detail">
      <header><span className={`kind-dot ${node.kind}`} /><h2>{node.title}</h2></header>
      {node.problems.length > 0 && (
        <ul className="problems">{node.problems.map((p, i) => <li key={i} className={p.severity}>{p.code}: {p.message}</li>)}</ul>
      )}
      <pre className="body">{node.body}</pre>
      <section className="links">
        <h3>Links</h3>
        {node.outbound.map((l, i) => <div key={i}>{l.relation} → {l.other_title ?? l.other_id}{l.other_title ? "" : " (dangling)"}</div>)}
        {node.inbound.map((l, i) => <div key={i}>{l.other_title ?? l.other_id} → {l.relation} (this)</div>)}
      </section>
      <footer>
        <button onClick={() => openEdit(node.kind as "event" | "document", node.id)}>Edit</button>
        <button onClick={() => del.mutate(node.id)}>Delete</button>
      </footer>
    </div>
  );
}
```

- [ ] **Step 3: `src/App.tsx`**

```tsx
import { Library } from "./views/Library";
import { Detail } from "./views/Detail";
import { useReindex } from "./api/hooks";

export default function App() {
  const reindex = useReindex();
  return (
    <div className="app">
      <header className="toolbar">
        <strong>Chronos</strong>
        <span className="view-switch">Library</span>
        <button onClick={() => reindex.mutate()}>Reindex</button>
      </header>
      <div className="workspace">
        <main className="main-surface"><Library /></main>
        <aside className="detail-panel"><Detail /></aside>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Type-check + commit**

Run: `npm run build` (tsc step must pass; forms imported next task may not exist yet — create empty stubs to satisfy imports, or sequence C6 before building).

```bash
git add src/views src/App.tsx
git commit -m "feat(frontend): Library view, Detail panel, app shell"
```

### Task C6: Event + Document forms

**Files:**
- Create: `src/forms/fields.tsx`, `src/forms/EventForm.tsx`, `src/forms/DocumentForm.tsx`

- [ ] **Step 1: `src/forms/fields.tsx` — shared inputs**

```tsx
export function TextField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return <label className="field">{label}<input value={value} onChange={(e) => onChange(e.target.value)} /></label>;
}
export function TagsInput({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  return (
    <label className="field">Tags (comma-separated)
      <input value={value.join(", ")} onChange={(e) => onChange(e.target.value.split(",").map((t) => t.trim()).filter(Boolean))} />
    </label>
  );
}
```

- [ ] **Step 2: `src/forms/EventForm.tsx`**

```tsx
import { useState } from "react";
import { commands } from "../api/client";
import { useUpsert } from "../api/hooks";
import { EdtfInput } from "../components/EdtfInput";
import { TextField, TagsInput } from "./fields";
import type { NodeDetail } from "../bindings";

export function EventForm({ editingDetail, onDone }: { editingDetail: NodeDetail | null; onDone: () => void }) {
  const fm = (editingDetail?.frontmatter ?? {}) as any;
  const [title, setTitle] = useState(editingDetail?.title ?? "");
  const [dateRaw, setDateRaw] = useState<string>(fm?.date?.raw ?? fm?.date ?? "");
  const [tags, setTags] = useState<string[]>(fm?.tags ?? []);
  const [body, setBody] = useState(editingDetail?.body ?? "");
  const upsert = useUpsert();

  // dry_run preview for the date chip
  const previewFn = async (raw: string) => {
    const draft = buildDraft({ id: editingDetail?.id ?? null, title, dateRaw: raw, tags, body });
    const r = await commands.upsertNode(draft, true);
    const detail = r.status === "ok" ? r.data : null;
    const dp = (detail?.frontmatter as any)?.date;
    return {
      display: dp ? `${dp.raw ?? raw} · ${dp.precision ?? ""}` : "",
      problems: (detail?.problems ?? []).filter((p: any) => p.code === "E_EDTF" || p.code === "E_DATE_INVARIANT"),
    };
  };

  const save = () => {
    const draft = buildDraft({ id: editingDetail?.id ?? null, title, dateRaw, tags, body });
    upsert.mutate({ draft, dryRun: false }, { onSuccess: onDone });
  };

  return (
    <div className="form">
      <h2>{editingDetail ? "Edit Event" : "New Event"}</h2>
      <TextField label="Title" value={title} onChange={setTitle} />
      <label className="field">Date<EdtfInput value={dateRaw} onChange={setDateRaw} previewFn={previewFn} /></label>
      <TagsInput value={tags} onChange={setTags} />
      <label className="field">Body<textarea value={body} onChange={(e) => setBody(e.target.value)} /></label>
      <div className="actions"><button onClick={save}>Save</button><button onClick={onDone}>Cancel</button></div>
      {upsert.isError && <p className="error">{String(upsert.error)}</p>}
    </div>
  );
}

// Build the Draft::Event shape the backend expects (serde tag = "kind").
function buildDraft(v: { id: string | null; title: string; dateRaw: string; tags: string[]; body: string }) {
  return {
    kind: "event",
    id: v.id,
    title: v.title,
    date: { Point: { raw: v.dateRaw } }, // see note below
    tags: v.tags,
    entities: [],
    concepts: [],
    links: [],
    body: v.body,
  };
}
```

> **Date serialization is the one fiddly bit.** `EventDate` serializes as `Point(Edtf)` / `Range{start,end}`, and `Edtf` has private fields with a custom serde impl (it round-trips through `raw`). Verify how `Edtf`/`EventDate` serialize by inspecting one indexed node's `frontmatter` JSON from `get_node` at runtime, then match `buildDraft`'s `date` shape to it. If `Edtf` deserializes from a bare string (likely, given `raw` is the source of truth), `date` becomes `{ Point: "2600 BC" }`. **Confirm against `edtf.rs` serde before finalizing.** This is the highest-risk spot in the frontend — get the round-trip from a real `dry_run` response, don't guess.

- [ ] **Step 3: `src/forms/DocumentForm.tsx`**

Mirror `EventForm` but with Document fields (no date; per SD-5.2 Document fields — title, plus optional `file_path`, `authors`, `published` etc.; check the `Document` struct and include the required ones). Build `{ kind: "document", id, title, tags, body, links: [], ...document-specific fields }`. Keep M0 minimal: title + tags + body + any required Document field; defer the rest.

- [ ] **Step 4: Type-check the whole frontend**

Run: `npm run build`
Expected: tsc passes, vite build emits `dist/`.

- [ ] **Step 5: Commit**

```bash
git add src/forms
git commit -m "feat(frontend): Event and Document forms with live date preview"
```

### Task C7: End-to-end smoke (manual, the M0 dogfood gate)

**Files:** none — verification task.

- [ ] **Step 1: Run the app against a scratch vault**

```bash
CHRONOS_VAULT=/tmp/chronos-dogfood cargo run -p chronos-app
# (or: CHRONOS_VAULT=/tmp/chronos-dogfood npm run tauri dev, once the tauri CLI is added)
```

- [ ] **Step 2: Walk the gate (SD-12 M0 row: "parse → index → list/detail → CRUD forms")**

Verify by hand:
- App opens, Library is empty.
- "New Event" → type "Fall of Rome", date "476", tag "antiquity" → date chip shows the parsed preview → Save → appears in Library.
- Select it → Detail shows title, body, no problems.
- "New Document" → create one → appears.
- Edit the event's title → Save → Library + Detail update without manual refresh (vault_changed invalidation).
- Delete the document → disappears from Library.
- Inspect `/tmp/chronos-dogfood/events/fall-of-rome.md` on disk — frontmatter + body present, slug = filename stem (SD invariant).
- "Reindex" button runs without error.

- [ ] **Step 3: Record the result**

Note any gate failures as follow-up tasks. If all pass, M0 is dogfood-complete.

---

## Verification (whole plan)

```bash
cargo test -p chronos-core -p chronos-index -p chronos-app
cargo clippy -p chronos-core -p chronos-index -p chronos-app --all-targets -- -D warnings
cargo fmt -p chronos-core -p chronos-index -p chronos-app
npm run test -- --run
npm run build
```

All green + the C7 manual gate = M0 complete.

---

## Self-Review

**Spec coverage (SD-12 M0 rows):**
- "Commands: list/get/upsert(+dry_run)/delete/reindex/attach_file/list_problems" → Tasks B4 (list/get/problems/reindex) + B5 (upsert/delete/attach). ✓ All seven present.
- "Frontend shell: Library, Detail panel, per-kind forms, EdtfInput" → C5 (Library, Detail), C6 (Event/Document forms), C4 (EdtfInput). ✓
- "Events + Documents forms first" → C6 builds exactly those two. ✓
- Validation command "ships with the validator" → upsert calls `validate_node`; dry_run powers live form validation (decision 4). ✓

**Out-of-scope guard:** No rename/timeline/graph/search/lens/watcher/claims-form tasks. ✓ (SD-12 places them M1–M3.)

**Type consistency:**
- `Draft`/`DraftEvent` defined A2, consumed B5 + C6 (`buildDraft` matches the serde `tag="kind"` enum). ✓
- `NodeDetail` defined B3, returned by B4/B5, consumed C5/C6. ✓
- `incremental` used as write-through in B5 (decision 3) matches its existing signature `(&mut self, &Vault)`. ✓
- specta derives (A1/A3) are the prerequisite for B5's bindings export. Ordered correctly. ✓

**Known soft spots flagged inline (not placeholders — real risks to resolve at implementation):**
1. tauri-specta / specta rc version compatibility (B1) — SD-14.1 fallback is `ts-rs` if it won't resolve.
2. `Edtf`/`EventDate` serde shape for `buildDraft` (C6) — resolve empirically from a real `dry_run` response, not by guessing.
3. tauri-specta v2 `Builder` API method names (B5) — verify against installed version.
4. `unwrap` result-envelope shape in hooks (C3) — confirm against generated `bindings.ts`.

These are explicitly called out at their task so the implementer stops and verifies rather than guessing.
```
