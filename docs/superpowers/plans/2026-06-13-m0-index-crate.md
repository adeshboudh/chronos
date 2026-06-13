# Chronos M0 Plan 2 — chronos-index SQLite Crate

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The `chronos-index` crate: SQLite schema with version-gated drop+rebuild, full + mtime-incremental build from a vault, cross-file validation, and the M0 query surface (paged node list with filters, node detail with resolved links, problems list) — everything SD-6 of `docs/chronos_system_design.md` requires for M0, fully tested.

**Architecture:** `chronos-index` depends on `chronos-core` and `rusqlite` (bundled SQLite, WAL). The index is a rebuildable cache, never authoritative (SD-8 vision / SD-6 design). The crate reads vault files (via `Vault::scan` + `fs::read_to_string`) but **never writes them** (SD-2.3). Plan 3 (Tauri commands + React shell) builds on this crate.

**Tech Stack:** Rust 2024, `rusqlite` (bundled), `serde_json`, plus existing workspace deps. Dev: `tempfile`.

**Scope cuts (per SD-12 milestone mapping):** `query_timeline` is M1, `local_graph` is M2, the `search` query function is M3. The `node_fts` table IS created and synced on every upsert now (SD-6.2 says the indexer syncs it always); only the bm25 query function waits.

**Design decisions locked in here (not in the design doc):**

1. **Problems lifecycle split.** File-attached codes (`E_YAML_PARSE`, `E_KIND`, `E_FIELD`, `E_DATE_INVARIANT`, `E_EDTF`, `E_SLUG_DUP`) are written when a file is (re)parsed and deleted by `file_path` when it is reindexed or removed. Cross-file codes (`E_RELATION_KIND`, `E_DUP_DIRECTION`, `E_LINK_DANGLING`, `W_ASSET_MISSING`) are deleted by code and recomputed from the `links`/`nodes`/`node_refs` tables on every index pass. To make `E_RELATION_KIND` fully recomputable (and avoid duplicate rows), the indexer **filters `E_RELATION_KIND` out of parse-time problems** — the cross pass re-derives both the from-side check (`allowed_from`) and the to-side check (`allowed`) from the tables. `validate_node` still runs at write time in plan 3 to block bad app saves; nothing changes there.
2. **Colliding slugs: index none of the colliding files.** A duplicated id makes every `to: x` reference ambiguous, so "as far as possible" for these files is problems-only. All colliding files get `E_SLUG_DUP`. (Task 11 records this in SD-13.)
3. **Write-through for plan 3 = `incremental()`.** A single-node upsert API is not needed: after an app save, `incremental()` finds exactly the one changed mtime and reindexes that file, then revalidates cross-file problems. One code path, no drift.
4. **Range date columns:** `date_raw` for a range is `"{start}/{end}"` (`"{start}/.."` when ongoing); `precision` is the **start's** precision; `circa` is true if either endpoint is circa; `sort_key_end` for an ongoing range holds the start's span end (queries use the `ongoing` flag, never that value, but the column stays NOT-NULL-when-dated per SD-6.2).
5. **Parse-failed files** have no `nodes` row, so the mtime diff reparses them on every `incremental()` call. Broken files are rare and parsing one file is sub-millisecond; accepted.

**rusqlite version note:** the plan pins `rusqlite = { version = "0.37", features = ["bundled"] }`. If `cargo check` reports no such version, use the latest on crates.io — every API used here (`Connection`, `transaction`, `pragma_update`, `params!`, `query_map`, `OptionalExtension`) has been stable since 0.29.

**Conventions for every task:** run commands from repo root `/mnt/vol1/PycharmProjects/chronos`. Commit messages: Conventional Commits, subject ≤ 50 chars, no body unless stated, no AI attribution.

---

## File Structure

```
Cargo.toml                          # Task 2: add member + serde_json workspace dep
crates/chronos-core/src/
├── problem.rs                      # Task 1: ProblemCode::from_wire, Severity::as_str
└── model.rs                        # Task 1: Node::tags, as_str on 3 enums
crates/chronos-index/
├── Cargo.toml                      # Task 2
└── src/
    ├── lib.rs                      # Task 2 (module decls + testutil grow per task)
    ├── schema.rs                   # Task 3 — DDL, Index, IndexError, version gate
    ├── indexer.rs                  # Tasks 4–7 — file rows, cross validation, full, incremental
    └── queries.rs                  # Tasks 8–10 — Filters, list, detail, problems
```

Responsibilities: `schema.rs` owns the connection and DDL; `indexer.rs` is the only writer of data rows; `queries.rs` is read-only. All SQL lives in this crate; `chronos-core` stays SQLite-free (SD-2.3).

---

### Task 1: chronos-core wire-string helpers

The index stores enum values as wire strings and reads them back. Core needs the missing halves.

**Files:**
- Modify: `crates/chronos-core/src/problem.rs`
- Modify: `crates/chronos-core/src/model.rs`

- [ ] **Step 1: Write failing tests** — append inside `mod tests` in `problem.rs`:

```rust
    #[test]
    fn from_wire_round_trips_every_code() {
        for code in [
            ProblemCode::YamlParse,
            ProblemCode::Kind,
            ProblemCode::Field,
            ProblemCode::DateInvariant,
            ProblemCode::Edtf,
            ProblemCode::RelationKind,
            ProblemCode::DupDirection,
            ProblemCode::LinkDangling,
            ProblemCode::SlugDup,
            ProblemCode::AssetMissing,
        ] {
            assert_eq!(ProblemCode::from_wire(code.as_str()), Some(code));
        }
        assert_eq!(ProblemCode::from_wire("E_NOPE"), None);
        assert_eq!(Severity::Error.as_str(), "error");
        assert_eq!(Severity::Warning.as_str(), "warning");
    }
```

And append inside `mod tests` in `model.rs`:

```rust
    #[test]
    fn node_tags_accessor() {
        let n = Node::Concept(Concept {
            id: "x".into(),
            name: "X".into(),
            tags: vec!["ai".into(), "history".into()],
            links: vec![],
            body: String::new(),
            extra: Default::default(),
        });
        assert_eq!(n.tags(), &["ai".to_string(), "history".to_string()]);
    }

    #[test]
    fn enum_wire_strings() {
        assert_eq!(Confidence::Established.as_str(), "established");
        assert_eq!(Confidence::Speculative.as_str(), "speculative");
        assert_eq!(EntityType::Org.as_str(), "org");
        assert_eq!(EntityType::Institution.as_str(), "institution");
        assert_eq!(ClaimStatus::Contested.as_str(), "contested");
        assert_eq!(ClaimStatus::Open.as_str(), "open");
    }
```

- [ ] **Step 2: Run to verify failure**

Run: `cargo test -p chronos-core`
Expected: compile error — `from_wire`, `Severity::as_str`, `Node::tags`, enum `as_str` not found.

- [ ] **Step 3: Implement** — in `problem.rs`, add to `impl ProblemCode`:

```rust
    /// Inverse of `as_str` for rows read back from the index.
    pub fn from_wire(s: &str) -> Option<ProblemCode> {
        Some(match s {
            "E_YAML_PARSE" => ProblemCode::YamlParse,
            "E_KIND" => ProblemCode::Kind,
            "E_FIELD" => ProblemCode::Field,
            "E_DATE_INVARIANT" => ProblemCode::DateInvariant,
            "E_EDTF" => ProblemCode::Edtf,
            "E_RELATION_KIND" => ProblemCode::RelationKind,
            "E_DUP_DIRECTION" => ProblemCode::DupDirection,
            "E_LINK_DANGLING" => ProblemCode::LinkDangling,
            "E_SLUG_DUP" => ProblemCode::SlugDup,
            "W_ASSET_MISSING" => ProblemCode::AssetMissing,
            _ => return None,
        })
    }
```

Add after the `Severity` enum:

```rust
impl Severity {
    pub fn as_str(self) -> &'static str {
        match self {
            Severity::Error => "error",
            Severity::Warning => "warning",
        }
    }
}
```

In `model.rs`, add to `impl Node`:

```rust
    pub fn tags(&self) -> &[String] {
        match self {
            Node::Event(n) => &n.tags,
            Node::Document(n) => &n.tags,
            Node::Entity(n) => &n.tags,
            Node::Concept(n) => &n.tags,
            Node::Claim(n) => &n.tags,
        }
    }
```

Add the three enum impls (place each right after its enum):

```rust
impl Confidence {
    pub fn as_str(self) -> &'static str {
        match self {
            Confidence::Established => "established",
            Confidence::Likely => "likely",
            Confidence::Disputed => "disputed",
            Confidence::Speculative => "speculative",
        }
    }
}

impl EntityType {
    pub fn as_str(self) -> &'static str {
        match self {
            EntityType::Person => "person",
            EntityType::Org => "org",
            EntityType::Place => "place",
            EntityType::Product => "product",
            EntityType::Party => "party",
            EntityType::Institution => "institution",
        }
    }
}

impl ClaimStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            ClaimStatus::Open => "open",
            ClaimStatus::Supported => "supported",
            ClaimStatus::Contested => "contested",
            ClaimStatus::Refuted => "refuted",
        }
    }
}
```

- [ ] **Step 4: Run tests**

Run: `cargo test -p chronos-core`
Expected: all pass (65 tests).

- [ ] **Step 5: Commit**

```bash
git add crates/chronos-core/src/problem.rs crates/chronos-core/src/model.rs
git commit -m "feat(core): wire-string helpers for index crate"
```

---

### Task 2: chronos-index crate scaffold

**Files:**
- Modify: `Cargo.toml` (workspace)
- Create: `crates/chronos-index/Cargo.toml`
- Create: `crates/chronos-index/src/lib.rs`

- [ ] **Step 1: Workspace `Cargo.toml`** — extend members and workspace deps:

```toml
[workspace]
resolver = "3"
members = ["crates/chronos-core", "crates/chronos-index"]

[workspace.dependencies]
serde = { version = "1", features = ["derive"] }
serde_json = "1"
serde_yaml_ng = "0.10"
thiserror = "2"
deunicode = "1"
```

- [ ] **Step 2: Crate manifest `crates/chronos-index/Cargo.toml`**

```toml
[package]
name = "chronos-index"
version = "0.1.0"
edition = "2024"

[dependencies]
chronos-core = { path = "../chronos-core" }
rusqlite = { version = "0.37", features = ["bundled"] }
serde = { workspace = true }
serde_json = { workspace = true }
thiserror = { workspace = true }

[dev-dependencies]
tempfile = "3"
```

- [ ] **Step 3: `crates/chronos-index/src/lib.rs`**

```rust
//! SQLite index over the vault: a rebuildable cache, never authoritative (SD-6).
//! Depends on chronos-core; reads vault files, never writes them (SD-2.3).

#[cfg(test)]
pub(crate) mod testutil {
    use chronos_core::vault::Vault;

    /// Temp vault with the given (vault-relative path, content) files.
    pub fn vault_with(files: &[(&str, &str)]) -> (tempfile::TempDir, Vault) {
        let dir = tempfile::tempdir().unwrap();
        let vault = Vault::init(dir.path()).unwrap();
        for (rel, content) in files {
            let p = dir.path().join(rel);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(p, content).unwrap();
        }
        (dir, vault)
    }
}
```

(Module declarations are added by later tasks as files appear.)

- [ ] **Step 4: Verify**

Run: `cargo check -p chronos-index`
Expected: `Finished` — first build compiles bundled SQLite, takes a minute.

- [ ] **Step 5: Commit**

```bash
git add Cargo.toml crates/chronos-index/
git commit -m "build: chronos-index crate scaffold"
```

---

### Task 3: Schema — DDL, version gate, Index handle

**Files:**
- Create: `crates/chronos-index/src/schema.rs`
- Modify: `crates/chronos-index/src/lib.rs` (add `pub mod schema;`)

- [ ] **Step 1: Write failing tests** — bottom of `schema.rs`:

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn open_creates_schema_and_version() {
        let dir = tempfile::tempdir().unwrap();
        let db = dir.path().join("index.db");
        let index = Index::open(&db).unwrap();
        let v: String = index
            .conn
            .query_row(
                "SELECT value FROM meta WHERE key='index_schema_version'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(v, INDEX_SCHEMA_VERSION.to_string());
        // all five tables exist
        let n: i64 = index
            .conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE name IN
                 ('meta','nodes','links','node_refs','problems','node_fts')",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert!(n >= 6, "expected all tables, found {n}");
    }

    #[test]
    fn reopen_keeps_data_at_same_version() {
        let dir = tempfile::tempdir().unwrap();
        let db = dir.path().join("index.db");
        {
            let index = Index::open(&db).unwrap();
            index
                .conn
                .execute(
                    "INSERT INTO nodes(id,kind,title,file_path,mtime)
                     VALUES('x','event','X','events/x.md',1)",
                    [],
                )
                .unwrap();
        }
        let index = Index::open(&db).unwrap();
        let n: i64 = index
            .conn
            .query_row("SELECT COUNT(*) FROM nodes", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 1, "same version => data survives reopen");
    }

    #[test]
    fn version_mismatch_drops_and_rebuilds() {
        let dir = tempfile::tempdir().unwrap();
        let db = dir.path().join("index.db");
        {
            let index = Index::open(&db).unwrap();
            index
                .conn
                .execute(
                    "INSERT INTO nodes(id,kind,title,file_path,mtime)
                     VALUES('x','event','X','events/x.md',1)",
                    [],
                )
                .unwrap();
            index
                .conn
                .execute(
                    "UPDATE meta SET value='0' WHERE key='index_schema_version'",
                    [],
                )
                .unwrap();
        }
        let index = Index::open(&db).unwrap();
        let n: i64 = index
            .conn
            .query_row("SELECT COUNT(*) FROM nodes", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 0, "version mismatch => drop and rebuild (SD-6.1)");
    }
}
```

- [ ] **Step 2: Run to verify failure**

Run: `cargo test -p chronos-index schema`
Expected: compile error — `Index` not found.

- [ ] **Step 3: Implement** — top of `schema.rs`:

```rust
//! DDL and index-schema versioning: mismatch ⇒ drop and full rebuild (SD-6.1).

use std::path::Path;

use rusqlite::{Connection, OptionalExtension};

/// Bump on any DDL change; there are no index migrations (SD-6.1).
pub const INDEX_SCHEMA_VERSION: i64 = 1;

#[derive(Debug, thiserror::Error)]
pub enum IndexError {
    #[error("sqlite: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("io: {0}")]
    Io(#[from] std::io::Error),
}

/// Owns the one writer connection (SD-6.1: single writer; the read pool is
/// plan-3 state wiring, not this crate's concern).
pub struct Index {
    pub(crate) conn: Connection,
}

/// SD-6.2, verbatim.
const DDL: &str = "
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE nodes (
    id           TEXT PRIMARY KEY,
    kind         TEXT NOT NULL,
    title        TEXT NOT NULL,
    date_raw     TEXT,
    sort_key     INTEGER,
    sort_key_end INTEGER,
    ongoing      INTEGER NOT NULL DEFAULT 0,
    precision    TEXT,
    circa        INTEGER NOT NULL DEFAULT 0,
    tags         TEXT NOT NULL DEFAULT '[]',
    meta         TEXT NOT NULL DEFAULT '{}',
    file_path    TEXT NOT NULL,
    mtime        INTEGER NOT NULL
);
CREATE INDEX idx_nodes_kind ON nodes(kind);
CREATE INDEX idx_nodes_window ON nodes(sort_key, sort_key_end);

CREATE TABLE links (
    id         INTEGER PRIMARY KEY,
    from_id    TEXT NOT NULL,
    to_id      TEXT NOT NULL,
    relation   TEXT NOT NULL,
    role       TEXT,
    confidence TEXT,
    note       TEXT,
    sources    TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX idx_links_from ON links(from_id);
CREATE INDEX idx_links_to   ON links(to_id);

CREATE TABLE node_refs (
    node_id   TEXT NOT NULL,
    ref_id    TEXT NOT NULL,
    ref_field TEXT NOT NULL,
    PRIMARY KEY (node_id, ref_id, ref_field)
);
CREATE INDEX idx_refs_ref ON node_refs(ref_id);

CREATE TABLE problems (
    id        INTEGER PRIMARY KEY,
    node_id   TEXT,
    file_path TEXT NOT NULL,
    code      TEXT NOT NULL,
    severity  TEXT NOT NULL,
    message   TEXT NOT NULL
);

CREATE VIRTUAL TABLE node_fts USING fts5(
    id UNINDEXED, title, body, tags, aliases,
    tokenize = 'unicode61 remove_diacritics 2'
);
";

impl Index {
    /// Open (creating if needed); wrong or missing schema version ⇒ drop+rebuild.
    pub fn open(db_path: &Path) -> Result<Index, IndexError> {
        let conn = Connection::open(db_path)?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "synchronous", "NORMAL")?; // cache; files are durability (SD-6.1)
        let mut index = Index { conn };
        if !index.schema_current()? {
            index.rebuild_schema()?;
        }
        Ok(index)
    }

    /// Fresh in-memory index for tests.
    pub fn open_in_memory() -> Result<Index, IndexError> {
        let conn = Connection::open_in_memory()?;
        let mut index = Index { conn };
        index.rebuild_schema()?;
        Ok(index)
    }

    fn schema_current(&self) -> Result<bool, IndexError> {
        let has_meta: bool = self.conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='meta')",
            [],
            |r| r.get(0),
        )?;
        if !has_meta {
            return Ok(false);
        }
        let v: Option<String> = self
            .conn
            .query_row(
                "SELECT value FROM meta WHERE key='index_schema_version'",
                [],
                |r| r.get(0),
            )
            .optional()?;
        Ok(v.as_deref() == Some(INDEX_SCHEMA_VERSION.to_string().as_str()))
    }

    fn rebuild_schema(&mut self) -> Result<(), IndexError> {
        let tx = self.conn.transaction()?;
        tx.execute_batch(
            "DROP TABLE IF EXISTS meta;
             DROP TABLE IF EXISTS nodes;
             DROP TABLE IF EXISTS links;
             DROP TABLE IF EXISTS node_refs;
             DROP TABLE IF EXISTS problems;
             DROP TABLE IF EXISTS node_fts;",
        )?;
        tx.execute_batch(DDL)?;
        tx.execute(
            "INSERT INTO meta(key,value) VALUES('index_schema_version', ?1)",
            [INDEX_SCHEMA_VERSION.to_string()],
        )?;
        tx.commit()?;
        Ok(())
    }
}
```

Add to `lib.rs` (above the testutil block):

```rust
pub mod schema;

pub use schema::{INDEX_SCHEMA_VERSION, Index, IndexError};
```

- [ ] **Step 4: Run tests**

Run: `cargo test -p chronos-index schema`
Expected: 3 passed.

- [ ] **Step 5: Commit**

```bash
git add crates/chronos-index/src/schema.rs crates/chronos-index/src/lib.rs
git commit -m "feat(index): schema DDL with version drop+rebuild"
```

---

### Task 4: Single-file row indexing

One parsed file → rows in `nodes`, `links`, `node_refs`, `node_fts`, `problems`. This is the unit both full and incremental builds call.

**Files:**
- Create: `crates/chronos-index/src/indexer.rs`
- Modify: `crates/chronos-index/src/lib.rs` (add `pub mod indexer;` and re-exports)

- [ ] **Step 1: Write failing tests** — bottom of `indexer.rs`:

```rust
#[cfg(test)]
mod tests {
    use super::*;
    use crate::schema::Index;

    fn index_one(content: &str, id: &str, rel_path: &str) -> Index {
        let index = Index::open_in_memory().unwrap();
        write_file_rows(
            &index.conn,
            &FileRecord { id, rel_path, mtime: 100, content },
        )
        .unwrap();
        index
    }

    #[test]
    fn event_row_has_date_columns() {
        let y = "---\nkind: event\ntitle: Cuban Missile Crisis\ndate: 1962\ntags: [cold-war]\n---\nbody\n";
        let index = index_one(y, "cuban-missile-crisis", "events/cuban-missile-crisis.md");
        let (kind, title, raw, sk, ske, ongoing, prec, circa, tags): (
            String, String, String, i64, i64, i64, String, i64, String,
        ) = index
            .conn
            .query_row(
                "SELECT kind,title,date_raw,sort_key,sort_key_end,ongoing,precision,circa,tags
                 FROM nodes WHERE id='cuban-missile-crisis'",
                [],
                |r| {
                    Ok((
                        r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?,
                        r.get(5)?, r.get(6)?, r.get(7)?, r.get(8)?,
                    ))
                },
            )
            .unwrap();
        assert_eq!(kind, "event");
        assert_eq!(title, "Cuban Missile Crisis");
        assert_eq!(raw, "1962");
        assert_eq!(sk, -2_922); // anchors from chronos-core tests
        assert_eq!(ske, -2_558);
        assert_eq!(ongoing, 0);
        assert_eq!(prec, "year");
        assert_eq!(circa, 0);
        assert_eq!(tags, "[\"cold-war\"]");
    }

    #[test]
    fn ongoing_range_and_circa() {
        let y = "---\nkind: event\ntitle: War\nstart_date: 2022-02-24\nend_date: \"\"\n---\n";
        let index = index_one(y, "war", "events/war.md");
        let (raw, ongoing): (String, i64) = index
            .conn
            .query_row(
                "SELECT date_raw, ongoing FROM nodes WHERE id='war'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(raw, "2022-02-24/..");
        assert_eq!(ongoing, 1);

        let y = "---\nkind: event\ntitle: Old\ndate: 194X~\n---\n";
        let index = index_one(y, "old", "events/old.md");
        let (prec, circa): (String, i64) = index
            .conn
            .query_row("SELECT precision, circa FROM nodes WHERE id='old'", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .unwrap();
        assert_eq!(prec, "decade");
        assert_eq!(circa, 1);
    }

    #[test]
    fn kind_meta_json() {
        let y = "---\nkind: entity\nname: OpenAI\ntype: org\naliases: [Open AI]\n---\n";
        let index = index_one(y, "openai", "entities/openai.md");
        let meta: String = index
            .conn
            .query_row("SELECT meta FROM nodes WHERE id='openai'", [], |r| r.get(0))
            .unwrap();
        let v: serde_json::Value = serde_json::from_str(&meta).unwrap();
        assert_eq!(v["type"], "org");
        assert_eq!(v["aliases"][0], "Open AI");

        let y = "---\nkind: document\ntitle: Paper\nurl: https://x.example\npublished_date: 2017-06-12\n---\n";
        let index = index_one(y, "paper", "documents/paper.md");
        let meta: String = index
            .conn
            .query_row("SELECT meta FROM nodes WHERE id='paper'", [], |r| r.get(0))
            .unwrap();
        let v: serde_json::Value = serde_json::from_str(&meta).unwrap();
        assert_eq!(v["url"], "https://x.example");
        assert_eq!(v["published_raw"], "2017-06-12");
        assert_eq!(v["published_sort_key"], 17_329);

        let y = "---\nkind: claim\nstatement: S\nstatus: contested\n---\n";
        let index = index_one(y, "s", "claims/s.md");
        let meta: String = index
            .conn
            .query_row("SELECT meta FROM nodes WHERE id='s'", [], |r| r.get(0))
            .unwrap();
        assert!(meta.contains("contested"), "{meta}");
    }

    #[test]
    fn links_refs_and_fts_rows() {
        let y = "---\nkind: event\ntitle: T\ndate: 1962\nentities: [openai]\nconcepts: [scaling]\nlinks:\n  - to: other\n    relation: causes\n    confidence: likely\n    sources: [paper]\n---\nSearchable body.\n";
        let index = index_one(y, "t", "events/t.md");
        let (to, rel, conf, sources): (String, String, String, String) = index
            .conn
            .query_row(
                "SELECT to_id, relation, confidence, sources FROM links WHERE from_id='t'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .unwrap();
        assert_eq!((to.as_str(), rel.as_str(), conf.as_str()), ("other", "causes", "likely"));
        assert_eq!(sources, "[\"paper\"]");

        let refs: i64 = index
            .conn
            .query_row("SELECT COUNT(*) FROM node_refs WHERE node_id='t'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(refs, 2);

        let hit: String = index
            .conn
            .query_row(
                "SELECT id FROM node_fts WHERE node_fts MATCH 'searchable'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(hit, "t");
    }

    #[test]
    fn parse_failure_indexes_problems_and_raw_fts() {
        let index = index_one("no frontmatter at all", "broken", "events/broken.md");
        let nodes: i64 = index
            .conn
            .query_row("SELECT COUNT(*) FROM nodes", [], |r| r.get(0))
            .unwrap();
        assert_eq!(nodes, 0);
        let (code, path): (String, String) = index
            .conn
            .query_row("SELECT code, file_path FROM problems", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .unwrap();
        assert_eq!(code, "E_YAML_PARSE");
        assert_eq!(path, "events/broken.md");
        // worst case (SD-5.4): raw content searchable
        let hit: String = index
            .conn
            .query_row(
                "SELECT id FROM node_fts WHERE node_fts MATCH 'frontmatter'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(hit, "broken");
    }

    #[test]
    fn relation_kind_parse_problems_are_filtered() {
        // from-side violation: entity cannot 'causes' — flagged by the cross
        // pass (Task 5), NOT stored as a parse problem (plan decision 1)
        let y = "---\nkind: entity\nname: O\ntype: org\nlinks:\n  - to: x\n    relation: causes\n---\n";
        let index = index_one(y, "o", "entities/o.md");
        let n: i64 = index
            .conn
            .query_row(
                "SELECT COUNT(*) FROM problems WHERE code='E_RELATION_KIND'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(n, 0);
    }

    #[test]
    fn reindex_replaces_all_rows() {
        let index = Index::open_in_memory().unwrap();
        let v1 = "---\nkind: event\ntitle: V1\ndate: 1962\nlinks:\n  - to: a\n    relation: causes\n---\nold body\n";
        let v2 = "---\nkind: event\ntitle: V2\ndate: 1963\n---\nnew body\n";
        for content in [v1, v2] {
            write_file_rows(
                &index.conn,
                &FileRecord { id: "e", rel_path: "events/e.md", mtime: 1, content },
            )
            .unwrap();
        }
        let title: String = index
            .conn
            .query_row("SELECT title FROM nodes WHERE id='e'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(title, "V2");
        let links: i64 = index
            .conn
            .query_row("SELECT COUNT(*) FROM links", [], |r| r.get(0))
            .unwrap();
        assert_eq!(links, 0, "old link rows replaced");
        let fts: i64 = index
            .conn
            .query_row("SELECT COUNT(*) FROM node_fts", [], |r| r.get(0))
            .unwrap();
        assert_eq!(fts, 1, "exactly one FTS row after reindex");
    }
}
```

- [ ] **Step 2: Run to verify failure**

Run: `cargo test -p chronos-index indexer`
Expected: compile error — `write_file_rows`, `FileRecord` not found.

- [ ] **Step 3: Implement** — top of `indexer.rs`:

```rust
//! Full build, mtime-incremental, single-file rows (SD-6.1).
//! Only this module writes data rows; queries.rs is read-only.

use chronos_core::frontmatter::parse_node;
use chronos_core::model::{EventDate, Node};
use chronos_core::problem::{Problem, ProblemCode};
use rusqlite::{Connection, params};

/// One vault file ready for indexing.
pub struct FileRecord<'a> {
    pub id: &'a str,
    /// Vault-relative, e.g. "events/x.md".
    pub rel_path: &'a str,
    pub mtime: i64,
    pub content: &'a str,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, serde::Serialize)]
pub struct IndexReport {
    pub indexed: usize,
    pub removed: usize,
    pub problem_count: usize,
}

pub(crate) fn insert_problem(conn: &Connection, p: &Problem) -> Result<(), rusqlite::Error> {
    conn.execute(
        "INSERT INTO problems(node_id, file_path, code, severity, message)
         VALUES(?1, ?2, ?3, ?4, ?5)",
        params![p.node_id, p.file_path, p.code.as_str(), p.severity.as_str(), p.message],
    )?;
    Ok(())
}

/// Remove every row belonging to a file: node, links it owns, refs, FTS,
/// and its file-attached problems.
pub(crate) fn delete_file_rows(
    conn: &Connection,
    id: &str,
    rel_path: &str,
) -> Result<(), rusqlite::Error> {
    conn.execute("DELETE FROM nodes WHERE id = ?1", [id])?;
    conn.execute("DELETE FROM links WHERE from_id = ?1", [id])?;
    conn.execute("DELETE FROM node_refs WHERE node_id = ?1", [id])?;
    conn.execute("DELETE FROM node_fts WHERE id = ?1", [id])?;
    conn.execute("DELETE FROM problems WHERE file_path = ?1", [rel_path])?;
    Ok(())
}

/// Parse one file and write all its rows. Returns true when a nodes row was
/// produced (parse succeeded), false for problems-only files — build reports
/// count node-producing files. E_RELATION_KIND parse problems are filtered:
/// the cross-file pass (revalidate_cross) re-derives them from the tables,
/// from-side and to-side both (plan decision 1).
pub(crate) fn write_file_rows(
    conn: &Connection,
    rec: &FileRecord,
) -> Result<bool, rusqlite::Error> {
    delete_file_rows(conn, rec.id, rec.rel_path)?;
    let outcome = parse_node(rec.id, rec.rel_path, rec.content);
    for p in outcome
        .problems
        .iter()
        .filter(|p| p.code != ProblemCode::RelationKind)
    {
        insert_problem(conn, p)?;
    }
    let Some(node) = &outcome.node else {
        // worst case (SD-5.4): id + raw content searchable, nothing else
        conn.execute(
            "INSERT INTO node_fts(id, title, body, tags, aliases)
             VALUES(?1, '', ?2, '', '')",
            params![rec.id, rec.content],
        )?;
        return Ok(false);
    };

    let (date_raw, sort_key, sort_key_end, ongoing, precision, circa) = date_columns(node);
    let tags_json = serde_json::to_string(node.tags()).expect("strings always serialize");
    let meta = meta_json(node).to_string();
    conn.execute(
        "INSERT INTO nodes(id, kind, title, date_raw, sort_key, sort_key_end,
                           ongoing, precision, circa, tags, meta, file_path, mtime)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
        params![
            node.id(),
            node.kind().as_str(),
            node.title(),
            date_raw,
            sort_key,
            sort_key_end,
            ongoing as i64,
            precision,
            circa as i64,
            tags_json,
            meta,
            rec.rel_path,
            rec.mtime,
        ],
    )?;

    for link in node.links() {
        conn.execute(
            "INSERT INTO links(from_id, to_id, relation, role, confidence, note, sources)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                node.id(),
                link.to,
                link.relation.as_str(),
                link.role,
                link.confidence.map(|c| c.as_str()),
                link.note,
                serde_json::to_string(&link.sources).expect("strings always serialize"),
            ],
        )?;
    }

    if let Node::Event(e) = node {
        for (field, refs) in [("entities", &e.entities), ("concepts", &e.concepts)] {
            for r in refs {
                conn.execute(
                    "INSERT OR IGNORE INTO node_refs(node_id, ref_id, ref_field)
                     VALUES(?1, ?2, ?3)",
                    params![node.id(), r, field],
                )?;
            }
        }
    }

    let aliases = match node {
        Node::Entity(en) => en.aliases.join(" "),
        _ => String::new(),
    };
    conn.execute(
        "INSERT INTO node_fts(id, title, body, tags, aliases)
         VALUES(?1, ?2, ?3, ?4, ?5)",
        params![node.id(), node.title(), node.body(), node.tags().join(" "), aliases],
    )?;
    Ok(true)
}

/// (date_raw, sort_key, sort_key_end, ongoing, precision, circa) per SD-6.2
/// and plan decision 4.
fn date_columns(
    node: &Node,
) -> (Option<String>, Option<i64>, Option<i64>, bool, Option<&'static str>, bool) {
    let Node::Event(e) = node else {
        return (None, None, None, false, None, false);
    };
    match &e.date {
        EventDate::Point(d) => (
            Some(d.raw().to_string()),
            Some(d.span_start()),
            Some(d.span_end()),
            false,
            Some(d.precision().as_str()),
            d.circa(),
        ),
        EventDate::Range { start, end } => {
            let raw = match end {
                Some(e2) => format!("{}/{}", start.raw(), e2.raw()),
                None => format!("{}/..", start.raw()),
            };
            let (end_key, ongoing) = match end {
                Some(e2) => (e2.span_end(), false),
                None => (start.span_end(), true),
            };
            let circa = start.circa() || end.as_ref().is_some_and(|e2| e2.circa());
            (
                Some(raw),
                Some(start.span_start()),
                Some(end_key),
                ongoing,
                Some(start.precision().as_str()),
                circa,
            )
        }
    }
}

/// Kind-specific JSON for the nodes.meta column (SD-6.2).
fn meta_json(node: &Node) -> serde_json::Value {
    match node {
        Node::Event(_) | Node::Concept(_) => serde_json::json!({}),
        Node::Document(d) => serde_json::json!({
            "url": d.url,
            "archived_url": d.archived_url,
            "file_path": d.file_path,
            "source": d.source,
            "published_raw": d.published_date.as_ref().map(|e| e.raw()),
            "published_sort_key": d.published_date.as_ref().map(|e| e.span_start()),
        }),
        Node::Entity(en) => serde_json::json!({
            "type": en.entity_type.as_str(),
            "aliases": en.aliases,
        }),
        Node::Claim(c) => serde_json::json!({ "status": c.status.as_str() }),
    }
}
```

Add to `lib.rs`:

```rust
pub mod indexer;
```

and extend the re-export block:

```rust
pub use indexer::{FileRecord, IndexReport};
```

- [ ] **Step 4: Run tests**

Run: `cargo test -p chronos-index indexer`
Expected: 7 passed.

- [ ] **Step 5: Commit**

```bash
git add crates/chronos-index/src/indexer.rs crates/chronos-index/src/lib.rs
git commit -m "feat(index): single-file row indexing"
```

---

### Task 5: Cross-file validation pass

Recomputes `E_RELATION_KIND`, `E_DUP_DIRECTION`, `E_LINK_DANGLING`, `W_ASSET_MISSING` from the tables (plan decision 1). Called by full and incremental builds.

**Files:**
- Modify: `crates/chronos-index/src/indexer.rs`

- [ ] **Step 1: Write failing tests** — append to `mod tests` in `indexer.rs`:

```rust
    fn codes(index: &Index) -> Vec<String> {
        let mut stmt = index
            .conn
            .prepare("SELECT code FROM problems ORDER BY code")
            .unwrap();
        let v = stmt
            .query_map([], |r| r.get::<_, String>(0))
            .unwrap()
            .map(Result::unwrap)
            .collect();
        v
    }

    #[test]
    fn cross_pass_flags_dangling_targets_sources_and_refs() {
        let (_dir, vault) = crate::testutil::vault_with(&[(
            "events/t.md",
            "---\nkind: event\ntitle: T\ndate: 1962\nentities: [ghost-entity]\nlinks:\n  - to: ghost-event\n    relation: causes\n    sources: [ghost-doc]\n---\n",
        )]);
        let index = Index::open_in_memory().unwrap();
        write_file_rows(
            &index.conn,
            &FileRecord {
                id: "t",
                rel_path: "events/t.md",
                mtime: 1,
                content: &std::fs::read_to_string(vault.root().join("events/t.md")).unwrap(),
            },
        )
        .unwrap();
        revalidate_cross(&index.conn, &vault).unwrap();
        assert_eq!(
            codes(&index),
            vec!["E_LINK_DANGLING", "E_LINK_DANGLING", "E_LINK_DANGLING"],
            "link target + source + entity ref all dangle"
        );
        let sev: String = index
            .conn
            .query_row("SELECT DISTINCT severity FROM problems", [], |r| r.get(0))
            .unwrap();
        assert_eq!(sev, "warning");
    }

    #[test]
    fn cross_pass_relation_kind_both_sides() {
        let files: &[(&str, &str)] = &[
            // from-side violation: entity cannot 'causes'
            (
                "entities/o.md",
                "---\nkind: entity\nname: O\ntype: org\nlinks:\n  - to: e1\n    relation: causes\n---\n",
            ),
            // to-side violation: involves must point at an entity, not an event
            (
                "events/e1.md",
                "---\nkind: event\ntitle: E1\ndate: 1962\nlinks:\n  - to: e2\n    relation: involves\n---\n",
            ),
            ("events/e2.md", "---\nkind: event\ntitle: E2\ndate: 1963\n---\n"),
        ];
        let (_dir, vault) = crate::testutil::vault_with(files);
        let index = Index::open_in_memory().unwrap();
        for (rel, _) in files {
            let id = rel.rsplit('/').next().unwrap().trim_end_matches(".md");
            let content = std::fs::read_to_string(vault.root().join(rel)).unwrap();
            write_file_rows(
                &index.conn,
                &FileRecord { id, rel_path: rel, mtime: 1, content: &content },
            )
            .unwrap();
        }
        revalidate_cross(&index.conn, &vault).unwrap();
        let n: i64 = index
            .conn
            .query_row(
                "SELECT COUNT(*) FROM problems WHERE code='E_RELATION_KIND'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(n, 2, "{:?}", codes(&index));
        // pass is idempotent: rerun does not duplicate rows
        // (e1 and e2 both exist, so there are no dangling rows — total is 2)
        revalidate_cross(&index.conn, &vault).unwrap();
        let n2: i64 = index
            .conn
            .query_row("SELECT COUNT(*) FROM problems", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n2, 2);
    }

    #[test]
    fn cross_pass_duplicate_direction() {
        let files: &[(&str, &str)] = &[
            (
                "entities/a.md",
                "---\nkind: entity\nname: A\ntype: org\nlinks:\n  - to: b\n    relation: related_to\n---\n",
            ),
            (
                "entities/b.md",
                "---\nkind: entity\nname: B\ntype: org\nlinks:\n  - to: a\n    relation: related_to\n---\n",
            ),
        ];
        let (_dir, vault) = crate::testutil::vault_with(files);
        let index = Index::open_in_memory().unwrap();
        for (rel, _) in files {
            let id = rel.rsplit('/').next().unwrap().trim_end_matches(".md");
            let content = std::fs::read_to_string(vault.root().join(rel)).unwrap();
            write_file_rows(
                &index.conn,
                &FileRecord { id, rel_path: rel, mtime: 1, content: &content },
            )
            .unwrap();
        }
        revalidate_cross(&index.conn, &vault).unwrap();
        let n: i64 = index
            .conn
            .query_row(
                "SELECT COUNT(*) FROM problems WHERE code='E_DUP_DIRECTION'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(n, 1, "one problem per pair, not two: {:?}", codes(&index));
    }

    #[test]
    fn cross_pass_asset_missing() {
        let (_dir, vault) = crate::testutil::vault_with(&[(
            "documents/d.md",
            "---\nkind: document\ntitle: D\nfile_path: assets/nope.pdf\n---\n",
        )]);
        let index = Index::open_in_memory().unwrap();
        let content = std::fs::read_to_string(vault.root().join("documents/d.md")).unwrap();
        write_file_rows(
            &index.conn,
            &FileRecord { id: "d", rel_path: "documents/d.md", mtime: 1, content: &content },
        )
        .unwrap();
        revalidate_cross(&index.conn, &vault).unwrap();
        assert_eq!(codes(&index), vec!["W_ASSET_MISSING"]);

        // create the asset; rerun; problem clears (SD-11.2 problems lifecycle)
        std::fs::write(vault.root().join("assets/nope.pdf"), b"x").unwrap();
        revalidate_cross(&index.conn, &vault).unwrap();
        assert!(codes(&index).is_empty());
    }
```

- [ ] **Step 2: Run to verify failure**

Run: `cargo test -p chronos-index cross_pass`
Expected: compile error — `revalidate_cross` not found.

- [ ] **Step 3: Implement** — add to `indexer.rs` (new imports at top: `use std::collections::{HashMap, HashSet};` and extend the chronos_core imports with `use chronos_core::model::{Kind, Relation};` and `use chronos_core::vault::Vault;`):

```rust
/// Delete + recompute every cross-file problem (plan decision 1).
/// E_SLUG_DUP is file-attached (written by build passes), not touched here.
pub(crate) fn revalidate_cross(conn: &Connection, vault: &Vault) -> Result<(), rusqlite::Error> {
    conn.execute(
        "DELETE FROM problems WHERE code IN
         ('E_RELATION_KIND','E_DUP_DIRECTION','E_LINK_DANGLING','W_ASSET_MISSING')",
        [],
    )?;
    let mut found: Vec<Problem> = Vec::new();

    let ids: HashSet<String> = {
        let mut stmt = conn.prepare("SELECT id FROM nodes")?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        rows.collect::<Result<_, _>>()?
    };
    let kinds: HashMap<String, (String, String)> = {
        // id -> (kind, file_path)
        let mut stmt = conn.prepare("SELECT id, kind, file_path FROM nodes")?;
        let rows = stmt.query_map([], |r| {
            Ok((r.get::<_, String>(0)?, (r.get::<_, String>(1)?, r.get::<_, String>(2)?)))
        })?;
        rows.collect::<Result<_, _>>()?
    };

    // -- links: dangling targets/sources + relation table, from- and to-side
    let link_rows: Vec<(String, String, String, String)> = {
        let mut stmt =
            conn.prepare("SELECT from_id, to_id, relation, sources FROM links")?;
        let rows = stmt.query_map([], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
        })?;
        rows.collect::<Result<_, _>>()?
    };
    let pair_set: HashSet<(String, String, String)> = link_rows
        .iter()
        .map(|(f, t, r, _)| (f.clone(), t.clone(), r.clone()))
        .collect();

    for (from, to, rel_str, sources) in &link_rows {
        let Some((from_kind, path)) = kinds.get(from) else { continue };
        let path = path.as_str();

        if !ids.contains(to) {
            found.push(Problem::new(
                ProblemCode::LinkDangling,
                path,
                Some(from),
                format!("link target '{to}' does not exist"),
            ));
        }
        let srcs: Vec<String> = serde_json::from_str(sources).unwrap_or_default();
        for s in &srcs {
            if !ids.contains(s) {
                found.push(Problem::new(
                    ProblemCode::LinkDangling,
                    path,
                    Some(from),
                    format!("link source '{s}' does not exist"),
                ));
            }
        }

        let (Some(rel), Some(fk)) = (Relation::from_str(rel_str), Kind::from_str(from_kind))
        else {
            continue;
        };
        if !rel.allowed_from(fk) {
            found.push(Problem::new(
                ProblemCode::RelationKind,
                path,
                Some(from),
                format!("{} cannot originate from a {} (§5.6)", rel.as_str(), fk.as_str()),
            ));
        } else if let Some(tk) = kinds.get(to).and_then(|(k, _)| Kind::from_str(k))
            && !rel.allowed(fk, tk)
        {
            found.push(Problem::new(
                ProblemCode::RelationKind,
                path,
                Some(from),
                format!(
                    "{} cannot point from {} to {} ('{to}', §5.6)",
                    rel.as_str(),
                    fk.as_str(),
                    tk.as_str()
                ),
            ));
        }

        // duplicate direction: flag once per pair, on the lexicographically
        // smaller endpoint (related_to is symmetric per SD-5.1; same-relation
        // reversal of any relation is the §5.6 both-directions error)
        if from < to && pair_set.contains(&(to.clone(), from.clone(), rel_str.clone())) {
            found.push(Problem::new(
                ProblemCode::DupDirection,
                path,
                Some(from),
                format!("'{}' stored in both directions between '{from}' and '{to}'", rel_str),
            ));
        }
    }

    // -- node_refs: dangling entities[]/concepts[]
    {
        let mut stmt = conn.prepare(
            "SELECT r.node_id, r.ref_id, r.ref_field, n.file_path
             FROM node_refs r JOIN nodes n ON n.id = r.node_id",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
            ))
        })?;
        for row in rows {
            let (node_id, ref_id, field, path) = row?;
            if !ids.contains(&ref_id) {
                found.push(Problem::new(
                    ProblemCode::LinkDangling,
                    path.as_str(),
                    Some(&node_id),
                    format!("{field} ref '{ref_id}' does not exist"),
                ));
            }
        }
    }

    // -- documents whose file_path asset is gone
    {
        let mut stmt = conn.prepare(
            "SELECT id, file_path, json_extract(meta, '$.file_path') FROM nodes
             WHERE kind = 'document' AND json_extract(meta, '$.file_path') IS NOT NULL",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        })?;
        for row in rows {
            let (id, path, asset) = row?;
            if !vault.root().join(&asset).exists() {
                found.push(Problem::new(
                    ProblemCode::AssetMissing,
                    path.as_str(),
                    Some(&id),
                    format!("attached file '{asset}' not found in vault"),
                ));
            }
        }
    }

    for p in &found {
        insert_problem(conn, p)?;
    }
    Ok(())
}
```

- [ ] **Step 4: Run tests**

Run: `cargo test -p chronos-index`
Expected: all pass. Sanity check for `cross_pass_relation_kind_both_sides`: `o -> e1 causes` is a from-side error and `e1 -> e2 involves` is a to-side error; both targets exist, so there are exactly 2 `E_RELATION_KIND` rows, 0 `E_LINK_DANGLING`, total 2.

- [ ] **Step 5: Commit**

```bash
git add crates/chronos-index/src/indexer.rs
git commit -m "feat(index): cross-file validation pass"
```

---

### Task 6: Full build

**Files:**
- Modify: `crates/chronos-index/src/indexer.rs`

- [ ] **Step 1: Write failing tests** — append to `mod tests`:

```rust
    fn sample_files() -> Vec<(&'static str, &'static str)> {
        vec![
            (
                "events/pyramid.md",
                "---\nkind: event\ntitle: Pyramid\ndate: \"-2599\"\n---\n",
            ),
            (
                "events/launch.md",
                "---\nkind: event\ntitle: Launch\ndate: 2022-11-30\nentities: [openai]\n---\n",
            ),
            ("entities/openai.md", "---\nkind: entity\nname: OpenAI\ntype: org\n---\n"),
            ("events/broken.md", "not a node"),
        ]
    }

    #[test]
    fn full_build_indexes_vault_and_validates() {
        let (_dir, vault) = crate::testutil::vault_with(&sample_files());
        let mut index = Index::open_in_memory().unwrap();
        let report = index.full_build(&vault).unwrap();
        assert_eq!(report.indexed, 3, "broken file parses to problems, not a node");
        assert_eq!(report.removed, 0);
        assert_eq!(report.problem_count, 1, "{:?}", codes(&index));

        let n: i64 = index
            .conn
            .query_row("SELECT COUNT(*) FROM nodes", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 3);

        // rebuild is idempotent
        let report2 = index.full_build(&vault).unwrap();
        assert_eq!(report2.indexed, 3);
        let n2: i64 = index
            .conn
            .query_row("SELECT COUNT(*) FROM problems", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n2, 1);

        // meta keys recorded (SD-6.2)
        let vs: String = index
            .conn
            .query_row(
                "SELECT value FROM meta WHERE key='vault_schema_version'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(vs, "1");
        let built: String = index
            .conn
            .query_row(
                "SELECT value FROM meta WHERE key='last_full_build_at'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert!(built.parse::<i64>().unwrap() > 0);
    }

    #[test]
    fn full_build_flags_slug_collisions_and_indexes_neither() {
        let mut files = sample_files();
        files.push(("claims/launch.md", "---\nkind: claim\nstatement: S\n---\n"));
        let (_dir, vault) = crate::testutil::vault_with(&files);
        let mut index = Index::open_in_memory().unwrap();
        let report = index.full_build(&vault).unwrap();
        assert_eq!(report.indexed, 2, "both 'launch' files skipped (plan decision 2)");
        let dup: i64 = index
            .conn
            .query_row(
                "SELECT COUNT(*) FROM problems WHERE code='E_SLUG_DUP'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(dup, 2, "one problem per colliding file");
        // launch's entity ref vanished with it; openai must NOT be flagged
        let n: i64 = index
            .conn
            .query_row("SELECT COUNT(*) FROM nodes WHERE id='launch'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 0);
    }
```

- [ ] **Step 2: Run to verify failure**

Run: `cargo test -p chronos-index full_build`
Expected: compile error — no method `full_build`.

- [ ] **Step 3: Implement** — add to `indexer.rs` (new imports: `use std::fs;`, `use std::time::UNIX_EPOCH;`, `use chronos_core::vault::ScanEntry;`, `use crate::schema::{Index, IndexError};`):

```rust
fn duplicate_ids(entries: &[ScanEntry]) -> HashSet<String> {
    let mut counts: HashMap<&str, u32> = HashMap::new();
    for e in entries {
        *counts.entry(e.id.as_str()).or_default() += 1;
    }
    counts
        .into_iter()
        .filter(|&(_, c)| c > 1)
        .map(|(s, _)| s.to_string())
        .collect()
}

fn slug_dup_problem(entry: &ScanEntry) -> Problem {
    Problem::new(
        ProblemCode::SlugDup,
        entry.rel_path.as_str(),
        Some(&entry.id),
        format!("id '{}' is used by more than one file (IDs are vault-global, §8.5)", entry.id),
    )
}

impl Index {
    /// Walk the vault, wipe data rows, reindex everything in one transaction
    /// (SD-6.1). Budget: < 5 s at 10k nodes (§12) — criterion bench lands M1
    /// with the synthetic vault.
    pub fn full_build(&mut self, vault: &chronos_core::vault::Vault) -> Result<IndexReport, IndexError> {
        let entries = vault.scan()?;
        let vault_schema = vault.config()?.schema_version;
        let dups = duplicate_ids(&entries);
        let tx = self.conn.transaction()?;
        tx.execute_batch(
            "DELETE FROM nodes; DELETE FROM links; DELETE FROM node_refs;
             DELETE FROM problems; DELETE FROM node_fts;",
        )?;
        let mut indexed = 0;
        for entry in &entries {
            if dups.contains(&entry.id) {
                insert_problem(&tx, &slug_dup_problem(entry))?;
                continue;
            }
            let content = fs::read_to_string(&entry.path)?;
            let made_node = write_file_rows(
                &tx,
                &FileRecord {
                    id: &entry.id,
                    rel_path: &entry.rel_path,
                    mtime: entry.mtime,
                    content: &content,
                },
            )?;
            if made_node {
                indexed += 1;
            }
        }
        revalidate_cross(&tx, vault)?;
        let now = std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);
        tx.execute(
            "INSERT OR REPLACE INTO meta(key,value) VALUES
             ('vault_schema_version', ?1), ('last_full_build_at', ?2)",
            params![vault_schema.to_string(), now.to_string()],
        )?;
        let problem_count: usize =
            tx.query_row("SELECT COUNT(*) FROM problems", [], |r| r.get(0))?;
        tx.commit()?;
        Ok(IndexReport { indexed, removed: 0, problem_count })
    }
}
```

- [ ] **Step 4: Run tests**

Run: `cargo test -p chronos-index`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add crates/chronos-index/src/indexer.rs
git commit -m "feat(index): full build from vault scan"
```

---

### Task 7: Incremental build (mtime diff)

Also the write-through vehicle for plan 3 (plan decision 3): after every app save/delete, the command layer calls `incremental()`.

**Files:**
- Modify: `crates/chronos-index/src/indexer.rs`

- [ ] **Step 1: Write failing tests** — append to `mod tests`:

```rust
    #[test]
    fn incremental_noop_when_nothing_changed() {
        let (_dir, vault) = crate::testutil::vault_with(&sample_files());
        let mut index = Index::open_in_memory().unwrap();
        index.full_build(&vault).unwrap();
        let report = index.incremental(&vault).unwrap();
        assert_eq!((report.indexed, report.removed), (0, 0));
    }

    #[test]
    fn incremental_picks_up_modify_add_remove() {
        let (dir, vault) = crate::testutil::vault_with(&sample_files());
        let mut index = Index::open_in_memory().unwrap();
        index.full_build(&vault).unwrap();

        // modify (force-mtime-diff: second-granularity mtimes may not tick)
        std::fs::write(
            dir.path().join("events/pyramid.md"),
            "---\nkind: event\ntitle: Great Pyramid\ndate: \"-2599\"\n---\n",
        )
        .unwrap();
        index
            .conn
            .execute("UPDATE nodes SET mtime = mtime - 10 WHERE id='pyramid'", [])
            .unwrap();
        // add
        std::fs::write(
            dir.path().join("concepts/scaling.md"),
            "---\nkind: concept\nname: Scaling\n---\n",
        )
        .unwrap();
        // remove
        std::fs::remove_file(dir.path().join("entities/openai.md")).unwrap();

        let report = index.incremental(&vault).unwrap();
        assert_eq!(report.indexed, 2, "pyramid + scaling");
        assert_eq!(report.removed, 1, "openai");

        let title: String = index
            .conn
            .query_row("SELECT title FROM nodes WHERE id='pyramid'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(title, "Great Pyramid");
        // launch's entities: [openai] now dangles — cross pass reran
        let dangle: i64 = index
            .conn
            .query_row(
                "SELECT COUNT(*) FROM problems WHERE code='E_LINK_DANGLING'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(dangle, 1);
    }

    #[test]
    fn incremental_clears_problems_of_removed_broken_file() {
        let (dir, vault) = crate::testutil::vault_with(&sample_files());
        let mut index = Index::open_in_memory().unwrap();
        let report = index.full_build(&vault).unwrap();
        assert_eq!(report.problem_count, 1, "broken.md yaml problem");

        std::fs::remove_file(dir.path().join("events/broken.md")).unwrap();
        let report = index.incremental(&vault).unwrap();
        assert_eq!(report.problem_count, 0, "{:?}", codes(&index));
        // its FTS fallback row is gone too
        let fts: i64 = index
            .conn
            .query_row("SELECT COUNT(*) FROM node_fts WHERE id='broken'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(fts, 0);
    }

    #[test]
    fn incremental_handles_kind_move() {
        let (dir, vault) = crate::testutil::vault_with(&sample_files());
        let mut index = Index::open_in_memory().unwrap();
        index.full_build(&vault).unwrap();

        // events/pyramid.md -> concepts/pyramid.md (hand-edit scenario)
        std::fs::remove_file(dir.path().join("events/pyramid.md")).unwrap();
        std::fs::write(
            dir.path().join("concepts/pyramid.md"),
            "---\nkind: concept\nname: Pyramid\n---\n",
        )
        .unwrap();
        index.incremental(&vault).unwrap();
        let (kind, path): (String, String) = index
            .conn
            .query_row(
                "SELECT kind, file_path FROM nodes WHERE id='pyramid'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(kind, "concept");
        assert_eq!(path, "concepts/pyramid.md");
        let n: i64 = index
            .conn
            .query_row("SELECT COUNT(*) FROM nodes WHERE id='pyramid'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 1, "exactly one row after the move");
    }
```

- [ ] **Step 2: Run to verify failure**

Run: `cargo test -p chronos-index incremental`
Expected: compile error — no method `incremental`.

- [ ] **Step 3: Implement** — add inside `impl Index` in `indexer.rs`:

```rust
    /// Diff (file_path, mtime) vault vs nodes table; reparse changed/new,
    /// delete vanished, revalidate cross-file problems (SD-6.1). Also the
    /// write-through path after app saves (plan decision 3).
    pub fn incremental(&mut self, vault: &chronos_core::vault::Vault) -> Result<IndexReport, IndexError> {
        let entries = vault.scan()?;
        let dups = duplicate_ids(&entries);
        let tx = self.conn.transaction()?;

        // current state: file_path -> (id, mtime)
        let mut by_path: HashMap<String, (String, i64)> = {
            let mut stmt = tx.prepare("SELECT file_path, id, mtime FROM nodes")?;
            let rows = stmt.query_map([], |r| {
                Ok((r.get::<_, String>(0)?, (r.get::<_, String>(1)?, r.get::<_, i64>(2)?)))
            })?;
            rows.collect::<Result<_, _>>()?
        };
        let scan_paths: HashSet<&str> =
            entries.iter().map(|e| e.rel_path.as_str()).collect();

        // removals first: a kind-move re-inserts the same id below (Task 7 test)
        let mut removed = 0;
        for (path, (id, _)) in &by_path {
            if !scan_paths.contains(path.as_str()) {
                delete_file_rows(&tx, id, path)?;
                removed += 1;
            }
        }
        // problems of vanished files that never had a nodes row (parse failures)
        let problem_paths: Vec<String> = {
            let mut stmt = tx.prepare("SELECT DISTINCT file_path FROM problems")?;
            let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
            rows.collect::<Result<_, _>>()?
        };
        for path in problem_paths {
            if !scan_paths.contains(path.as_str()) {
                let id = path
                    .rsplit('/')
                    .next()
                    .unwrap_or(&path)
                    .trim_end_matches(".md");
                delete_file_rows(&tx, id, &path)?;
            }
        }

        let mut indexed = 0;
        for entry in &entries {
            if dups.contains(&entry.id) {
                delete_file_rows(&tx, &entry.id, &entry.rel_path)?;
                insert_problem(&tx, &slug_dup_problem(entry))?;
                continue;
            }
            match by_path.remove(&entry.rel_path) {
                Some((_, mtime)) if mtime == entry.mtime => {} // unchanged
                _ => {
                    let content = fs::read_to_string(&entry.path)?;
                    let made_node = write_file_rows(
                        &tx,
                        &FileRecord {
                            id: &entry.id,
                            rel_path: &entry.rel_path,
                            mtime: entry.mtime,
                            content: &content,
                        },
                    )?;
                    if made_node {
                        indexed += 1;
                    }
                }
            }
        }

        revalidate_cross(&tx, vault)?;
        let problem_count: usize =
            tx.query_row("SELECT COUNT(*) FROM problems", [], |r| r.get(0))?;
        tx.commit()?;
        Ok(IndexReport { indexed, removed, problem_count })
    }
```

Note one subtlety the tests cover: parse-failed files have no `nodes` row, so they are reindexed every run (plan decision 5) — `write_file_rows` starts with `delete_file_rows`, so their problems never duplicate. The dup-slug branch deletes any previously-indexed row for that id before flagging.

- [ ] **Step 4: Run tests**

Run: `cargo test -p chronos-index`
Expected: all pass. The borrow checker may complain about `by_path` being read in the removal loop and mutated later — that is fine as written (`remove` happens after the immutable loop ends); if it complains about `tx.prepare` borrows, ensure each `stmt` lives inside its own `{ }` block as shown.

- [ ] **Step 5: Commit**

```bash
git add crates/chronos-index/src/indexer.rs
git commit -m "feat(index): mtime-incremental indexing"
```

---

### Task 8: Queries — paged node list with filters

**Files:**
- Create: `crates/chronos-index/src/queries.rs`
- Modify: `crates/chronos-index/src/lib.rs` (add `pub mod queries;` and re-exports)

- [ ] **Step 1: Write failing tests** — bottom of `queries.rs`:

```rust
#[cfg(test)]
mod tests {
    use super::*;
    use crate::schema::Index;

    fn built_index() -> (tempfile::TempDir, Index) {
        let files: &[(&str, &str)] = &[
            (
                "events/pyramid.md",
                "---\nkind: event\ntitle: Pyramid\ndate: \"-2599\"\ntags: [ancient]\n---\n",
            ),
            (
                "events/launch.md",
                "---\nkind: event\ntitle: Launch\ndate: 2022-11-30\ntags: [ai]\nentities: [openai]\n---\n",
            ),
            (
                "events/funding.md",
                "---\nkind: event\ntitle: Funding\ndate: 2019-07\nlinks:\n  - to: openai\n    relation: involves\n---\n",
            ),
            ("entities/openai.md", "---\nkind: entity\nname: OpenAI\ntype: org\n---\n"),
            ("concepts/scaling.md", "---\nkind: concept\nname: Scaling\n---\n"),
        ];
        let (dir, vault) = crate::testutil::vault_with(files);
        let mut index = Index::open_in_memory().unwrap();
        index.full_build(&vault).unwrap();
        (dir, index)
    }

    #[test]
    fn list_orders_by_sort_key_bce_first_undated_last() {
        let (_dir, index) = built_index();
        let page = index.list_nodes(None, &Filters::default(), 100, 0).unwrap();
        assert_eq!(page.total, 5);
        let ids: Vec<&str> = page.items.iter().map(|n| n.id.as_str()).collect();
        // dated ascending (BCE first), then undated ordered by title
        assert_eq!(ids, vec!["pyramid", "funding", "launch", "openai", "scaling"]);
        assert!(page.items[0].sort_key.unwrap() < -1_000_000);
        assert_eq!(page.items[0].tags, vec!["ancient".to_string()]);
    }

    #[test]
    fn list_filters_by_kind_and_tag() {
        let (_dir, index) = built_index();
        let page = index
            .list_nodes(Some(chronos_core::model::Kind::Event), &Filters::default(), 100, 0)
            .unwrap();
        assert_eq!(page.total, 3);

        let f = Filters { tags: vec!["ai".into()], ..Default::default() };
        let page = index.list_nodes(None, &f, 100, 0).unwrap();
        assert_eq!(page.total, 1);
        assert_eq!(page.items[0].id, "launch");
    }

    #[test]
    fn entity_filter_unions_refs_and_involves_links() {
        let (_dir, index) = built_index();
        // launch references openai via entities[]; funding via an involves link
        let f = Filters { entities: vec!["openai".into()], ..Default::default() };
        let page = index.list_nodes(None, &f, 100, 0).unwrap();
        let ids: Vec<&str> = page.items.iter().map(|n| n.id.as_str()).collect();
        assert_eq!(ids, vec!["funding", "launch"], "union semantics (SD-6.3)");
    }

    #[test]
    fn pagination_caps_items_but_reports_total() {
        let (_dir, index) = built_index();
        let page = index.list_nodes(None, &Filters::default(), 2, 1).unwrap();
        assert_eq!(page.total, 5);
        assert_eq!(page.items.len(), 2);
        assert_eq!(page.items[0].id, "funding", "offset 1 skips pyramid");
    }
}
```

- [ ] **Step 2: Run to verify failure**

Run: `cargo test -p chronos-index queries`
Expected: compile error — `Filters`, `list_nodes` not found.

- [ ] **Step 3: Implement** — top of `queries.rs`:

```rust
//! Read-only query surface (SD-6.3). M0 scope: list, detail, problems.
//! query_timeline lands M1, local_graph M2, search M3.

use chronos_core::model::Kind;
use serde::{Deserialize, Serialize};

use crate::schema::{Index, IndexError};

/// The one filter payload shared by list_nodes / query_timeline / search and
/// persisted by a Lens (SD-6.3).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Filters {
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub entities: Vec<String>,
    #[serde(default)]
    pub concepts: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct NodeSummary {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub date_raw: Option<String>,
    pub sort_key: Option<i64>,
    pub sort_key_end: Option<i64>,
    pub ongoing: bool,
    pub precision: Option<String>,
    pub circa: bool,
    pub tags: Vec<String>,
    pub meta: serde_json::Value,
    pub file_path: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct Page<T> {
    pub items: Vec<T>,
    pub total: i64,
}

const SUMMARY_COLS: &str = "id, kind, title, date_raw, sort_key, sort_key_end,
                            ongoing, precision, circa, tags, meta, file_path";

pub(crate) fn row_to_summary(r: &rusqlite::Row) -> Result<NodeSummary, rusqlite::Error> {
    let tags_json: String = r.get(9)?;
    let meta_json: String = r.get(10)?;
    Ok(NodeSummary {
        id: r.get(0)?,
        kind: r.get(1)?,
        title: r.get(2)?,
        date_raw: r.get(3)?,
        sort_key: r.get(4)?,
        sort_key_end: r.get(5)?,
        ongoing: r.get::<_, i64>(6)? != 0,
        precision: r.get(7)?,
        circa: r.get::<_, i64>(8)? != 0,
        tags: serde_json::from_str(&tags_json).unwrap_or_default(),
        meta: serde_json::from_str(&meta_json).unwrap_or(serde_json::Value::Null),
        file_path: r.get(11)?,
    })
}

/// WHERE clause + positional string params for kind + Filters (SD-6.3:
/// entity/concept filters are the union of node_refs and link rows).
fn build_where(kind: Option<Kind>, f: &Filters) -> (String, Vec<String>) {
    let mut clauses = vec!["1=1".to_string()];
    let mut params: Vec<String> = Vec::new();
    if let Some(k) = kind {
        clauses.push("kind = ?".into());
        params.push(k.as_str().to_string());
    }
    for t in &f.tags {
        clauses.push(
            "EXISTS (SELECT 1 FROM json_each(nodes.tags) je WHERE je.value = ?)".into(),
        );
        params.push(t.clone());
    }
    for e in &f.entities {
        clauses.push(
            "(EXISTS (SELECT 1 FROM node_refs r WHERE r.node_id = nodes.id
                      AND r.ref_field = 'entities' AND r.ref_id = ?)
              OR EXISTS (SELECT 1 FROM links l WHERE l.from_id = nodes.id
                      AND l.relation = 'involves' AND l.to_id = ?))"
                .into(),
        );
        params.push(e.clone());
        params.push(e.clone());
    }
    for c in &f.concepts {
        clauses.push(
            "(EXISTS (SELECT 1 FROM node_refs r WHERE r.node_id = nodes.id
                      AND r.ref_field = 'concepts' AND r.ref_id = ?)
              OR EXISTS (SELECT 1 FROM links l WHERE l.from_id = nodes.id
                      AND l.relation IN ('mentions','concerns') AND l.to_id = ?))"
                .into(),
        );
        params.push(c.clone());
        params.push(c.clone());
    }
    (clauses.join(" AND "), params)
}

impl Index {
    /// Library view query: sorted by sort_key then title, undated last (SD-7.2).
    pub fn list_nodes(
        &self,
        kind: Option<Kind>,
        filters: &Filters,
        limit: i64,
        offset: i64,
    ) -> Result<Page<NodeSummary>, IndexError> {
        let (where_sql, params) = build_where(kind, filters);
        let total: i64 = self.conn.query_row(
            &format!("SELECT COUNT(*) FROM nodes WHERE {where_sql}"),
            rusqlite::params_from_iter(&params),
            |r| r.get(0),
        )?;
        let sql = format!(
            "SELECT {SUMMARY_COLS} FROM nodes WHERE {where_sql}
             ORDER BY (sort_key IS NULL), sort_key, title
             LIMIT {limit} OFFSET {offset}"
        );
        let mut stmt = self.conn.prepare(&sql)?;
        let rows = stmt.query_map(rusqlite::params_from_iter(&params), row_to_summary)?;
        let items = rows.collect::<Result<Vec<_>, _>>()?;
        Ok(Page { items, total })
    }
}
```

Add to `lib.rs`:

```rust
pub mod queries;
```

and extend the re-export block:

```rust
pub use queries::{Filters, NodeSummary, Page};
```

- [ ] **Step 4: Run tests**

Run: `cargo test -p chronos-index`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add crates/chronos-index/src/queries.rs crates/chronos-index/src/lib.rs
git commit -m "feat(index): paged node list with filters"
```

---

### Task 9: Queries — node detail with resolved links

**Files:**
- Modify: `crates/chronos-index/src/queries.rs`
- Modify: `crates/chronos-index/src/lib.rs` (extend re-exports)

- [ ] **Step 1: Write failing tests** — append to `mod tests` in `queries.rs`:

```rust
    #[test]
    fn get_node_resolves_links_both_directions() {
        let files: &[(&str, &str)] = &[
            (
                "events/a.md",
                "---\nkind: event\ntitle: A\ndate: 1960\nlinks:\n  - to: b\n    relation: causes\n    note: chain\n  - to: ghost\n    relation: causes\n---\n",
            ),
            ("events/b.md", "---\nkind: event\ntitle: B\ndate: 1961\n---\n"),
        ];
        let (_dir, vault) = crate::testutil::vault_with(files);
        let mut index = Index::open_in_memory().unwrap();
        index.full_build(&vault).unwrap();

        let a = index.get_node("a").unwrap().unwrap();
        assert_eq!(a.summary.title, "A");
        assert_eq!(a.outbound.len(), 2);
        let live = a.outbound.iter().find(|l| l.other_id == "b").unwrap();
        assert_eq!(live.other_title.as_deref(), Some("B"));
        assert_eq!(live.other_kind.as_deref(), Some("event"));
        assert_eq!(live.relation, "causes");
        assert_eq!(live.note.as_deref(), Some("chain"));
        let ghost = a.outbound.iter().find(|l| l.other_id == "ghost").unwrap();
        assert!(ghost.other_title.is_none(), "dangling target has no title");
        // a's dangling link shows up among a's problems
        assert!(
            a.problems.iter().any(|p| p.code
                == chronos_core::problem::ProblemCode::LinkDangling),
            "{:?}",
            a.problems
        );

        let b = index.get_node("b").unwrap().unwrap();
        assert_eq!(b.inbound.len(), 1);
        assert_eq!(b.inbound[0].other_id, "a");
        assert_eq!(b.inbound[0].other_title.as_deref(), Some("A"));

        assert!(index.get_node("nope").unwrap().is_none());
    }

    #[test]
    fn get_node_carries_entity_and_concept_refs() {
        let files: &[(&str, &str)] = &[
            (
                "events/e.md",
                "---\nkind: event\ntitle: E\ndate: 1970\nentities: [x]\nconcepts: [y]\n---\n",
            ),
            ("entities/x.md", "---\nkind: entity\nname: X\ntype: org\n---\n"),
            ("concepts/y.md", "---\nkind: concept\nname: Y\n---\n"),
        ];
        let (_dir, vault) = crate::testutil::vault_with(files);
        let mut index = Index::open_in_memory().unwrap();
        index.full_build(&vault).unwrap();
        let e = index.get_node("e").unwrap().unwrap();
        assert_eq!(e.entities, vec!["x".to_string()]);
        assert_eq!(e.concepts, vec!["y".to_string()]);
    }
```

- [ ] **Step 2: Run to verify failure**

Run: `cargo test -p chronos-index get_node`
Expected: compile error — no method `get_node`.

- [ ] **Step 3: Implement** — add to `queries.rs` (extend imports: `use chronos_core::problem::{Problem, ProblemCode};`):

```rust
/// One edge as the Detail panel renders it: the other endpoint resolved to a
/// title when it exists (SD-7.2 get_node).
#[derive(Debug, Clone, Serialize)]
pub struct ResolvedLink {
    pub other_id: String,
    /// None = dangling target.
    pub other_title: Option<String>,
    pub other_kind: Option<String>,
    pub relation: String,
    pub role: Option<String>,
    pub confidence: Option<String>,
    pub note: Option<String>,
    pub sources: Vec<String>,
}

/// Indexed node detail. The markdown body is NOT here — bodies live in files
/// and FTS only (SD-6.2); plan 3's get_node command reads the file for it.
#[derive(Debug, Serialize)]
pub struct NodeRecord {
    pub summary: NodeSummary,
    pub entities: Vec<String>,
    pub concepts: Vec<String>,
    pub outbound: Vec<ResolvedLink>,
    pub inbound: Vec<ResolvedLink>,
    pub problems: Vec<Problem>,
}

fn row_to_link(r: &rusqlite::Row) -> Result<ResolvedLink, rusqlite::Error> {
    let sources_json: String = r.get(7)?;
    Ok(ResolvedLink {
        other_id: r.get(0)?,
        other_title: r.get(1)?,
        other_kind: r.get(2)?,
        relation: r.get(3)?,
        role: r.get(4)?,
        confidence: r.get(5)?,
        note: r.get(6)?,
        sources: serde_json::from_str(&sources_json).unwrap_or_default(),
    })
}

pub(crate) fn rows_to_problems(
    stmt: &mut rusqlite::Statement,
    params: impl rusqlite::Params,
) -> Result<Vec<Problem>, rusqlite::Error> {
    let rows = stmt.query_map(params, |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, Option<String>>(2)?,
            r.get::<_, String>(3)?,
        ))
    })?;
    let mut out = Vec::new();
    for row in rows {
        let (code, file_path, node_id, message) = row?;
        // unknown codes (future schema) are skipped, never a panic
        let Some(code) = ProblemCode::from_wire(&code) else { continue };
        out.push(Problem::new(code, file_path, node_id.as_deref(), message));
    }
    Ok(out)
}

impl Index {
    pub fn get_node(&self, id: &str) -> Result<Option<NodeRecord>, IndexError> {
        use rusqlite::OptionalExtension;
        let summary = self
            .conn
            .query_row(
                &format!("SELECT {SUMMARY_COLS} FROM nodes WHERE id = ?1"),
                [id],
                row_to_summary,
            )
            .optional()?;
        let Some(summary) = summary else { return Ok(None) };

        let refs = |field: &str| -> Result<Vec<String>, rusqlite::Error> {
            let mut stmt = self.conn.prepare(
                "SELECT ref_id FROM node_refs WHERE node_id = ?1 AND ref_field = ?2
                 ORDER BY ref_id",
            )?;
            let rows = stmt.query_map([id, field], |r| r.get(0))?;
            rows.collect()
        };

        let mut out_stmt = self.conn.prepare(
            "SELECT l.to_id, t.title, t.kind, l.relation, l.role, l.confidence,
                    l.note, l.sources
             FROM links l LEFT JOIN nodes t ON t.id = l.to_id
             WHERE l.from_id = ?1 ORDER BY l.id",
        )?;
        let outbound = out_stmt
            .query_map([id], row_to_link)?
            .collect::<Result<Vec<_>, _>>()?;

        let mut in_stmt = self.conn.prepare(
            "SELECT l.from_id, f.title, f.kind, l.relation, l.role, l.confidence,
                    l.note, l.sources
             FROM links l JOIN nodes f ON f.id = l.from_id
             WHERE l.to_id = ?1 ORDER BY l.id",
        )?;
        let inbound = in_stmt
            .query_map([id], row_to_link)?
            .collect::<Result<Vec<_>, _>>()?;

        let mut p_stmt = self.conn.prepare(
            "SELECT code, file_path, node_id, message FROM problems
             WHERE node_id = ?1 OR file_path = ?2 ORDER BY id",
        )?;
        let problems = rows_to_problems(&mut p_stmt, [id, summary.file_path.as_str()])?;

        Ok(Some(NodeRecord {
            entities: refs("entities")?,
            concepts: refs("concepts")?,
            summary,
            outbound,
            inbound,
            problems,
        }))
    }
}
```

- [ ] **Step 4: Run tests**

Run: `cargo test -p chronos-index`
Expected: all pass.

- [ ] **Step 5: Extend `lib.rs` re-exports**

```rust
pub use queries::{Filters, NodeRecord, NodeSummary, Page, ResolvedLink};
```

Run: `cargo check -p chronos-index` — clean.

- [ ] **Step 6: Commit**

```bash
git add crates/chronos-index/src/queries.rs crates/chronos-index/src/lib.rs
git commit -m "feat(index): node detail query with resolved links"
```

---

### Task 10: Queries — problems list

**Files:**
- Modify: `crates/chronos-index/src/queries.rs`

- [ ] **Step 1: Write failing test** — append to `mod tests`:

```rust
    #[test]
    fn list_problems_orders_errors_first() {
        let files: &[(&str, &str)] = &[
            ("events/broken.md", "not a node"),
            (
                "events/dangler.md",
                "---\nkind: event\ntitle: D\ndate: 1970\nlinks:\n  - to: ghost\n    relation: causes\n---\n",
            ),
        ];
        let (_dir, vault) = crate::testutil::vault_with(files);
        let mut index = Index::open_in_memory().unwrap();
        index.full_build(&vault).unwrap();
        let problems = index.list_problems().unwrap();
        assert_eq!(problems.len(), 2);
        assert_eq!(
            problems[0].severity,
            chronos_core::problem::Severity::Error,
            "errors sort before warnings"
        );
        assert_eq!(problems[0].file_path, "events/broken.md");
        assert_eq!(
            problems[1].code,
            chronos_core::problem::ProblemCode::LinkDangling
        );
    }
```

- [ ] **Step 2: Run to verify failure**

Run: `cargo test -p chronos-index list_problems`
Expected: compile error — no method `list_problems`.

- [ ] **Step 3: Implement** — add inside `impl Index` in `queries.rs`:

```rust
    /// Problems panel feed (SD-7.2): errors first, then by file.
    pub fn list_problems(&self) -> Result<Vec<Problem>, IndexError> {
        let mut stmt = self.conn.prepare(
            "SELECT code, file_path, node_id, message FROM problems
             ORDER BY severity, file_path, id", // 'error' < 'warning' lexicographically
        )?;
        Ok(rows_to_problems(&mut stmt, [])?)
    }
```

- [ ] **Step 4: Run tests**

Run: `cargo test -p chronos-index`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add crates/chronos-index/src/queries.rs
git commit -m "feat(index): problems query"
```

---

### Task 11: Polish — lints, doc truth

**Files:**
- Modify: `crates/chronos-index/src/lib.rs` (final shape below)
- Modify: `docs/chronos_system_design.md` (SD-13 addition)
- Modify: `CLAUDE.md` (repo state + commands)

- [ ] **Step 1: Final `lib.rs` shape** — confirm it reads:

```rust
//! SQLite index over the vault: a rebuildable cache, never authoritative (SD-6).
//! Depends on chronos-core; reads vault files, never writes them (SD-2.3).

pub mod indexer;
pub mod queries;
pub mod schema;

pub use indexer::{FileRecord, IndexReport};
pub use queries::{Filters, NodeRecord, NodeSummary, Page, ResolvedLink};
pub use schema::{INDEX_SCHEMA_VERSION, Index, IndexError};

#[cfg(test)]
pub(crate) mod testutil {
    use chronos_core::vault::Vault;

    /// Temp vault with the given (vault-relative path, content) files.
    pub fn vault_with(files: &[(&str, &str)]) -> (tempfile::TempDir, Vault) {
        let dir = tempfile::tempdir().unwrap();
        let vault = Vault::init(dir.path()).unwrap();
        for (rel, content) in files {
            let p = dir.path().join(rel);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(p, content).unwrap();
        }
        (dir, vault)
    }
}
```

- [ ] **Step 2: Lints and format**

Run:
```bash
cargo fmt -p chronos-core -p chronos-index
cargo clippy -p chronos-core -p chronos-index --all-targets -- -D warnings
```
Expected: clean. Fix anything surfaced (likely candidates: `needless_borrow` on `&params`, `collapsible_if` — collapse with let-chains as done in chronos-core).

- [ ] **Step 3: Full suite**

Run: `cargo test -p chronos-core -p chronos-index`
Expected: all pass (65 core + ~20 index).

- [ ] **Step 4: Record the slug-collision policy in SD-13** — append to the numbered list in `docs/chronos_system_design.md` SD-13:

```markdown
7. **Colliding slugs index as problems only** — when two files share a stem, none of the colliding files get index rows (every `to:` reference to that id would be ambiguous); each file is flagged `E_SLUG_DUP`. "Indexed as far as possible" (§8.5) for these files is the problems table itself.
```

- [ ] **Step 5: Update `CLAUDE.md`** — repository state line becomes:

```markdown
Chronos has a Cargo workspace with `crates/chronos-core` (domain crate) and `crates/chronos-index` (SQLite index crate) — M0 backend complete. No Tauri shell or frontend yet.
```

And the Commands section becomes:

```markdown
## Commands

```bash
# Run tests (no Tauri build required)
cargo test -p chronos-core -p chronos-index

# Lint
cargo clippy -p chronos-core -p chronos-index --all-targets -- -D warnings

# Format
cargo fmt -p chronos-core -p chronos-index
```
```

- [ ] **Step 6: Commit**

```bash
git add crates/chronos-index/src/lib.rs docs/chronos_system_design.md CLAUDE.md
git commit -m "chore(index): re-exports, lints, doc truth"
```

---

## What Plan 3 Builds on This

- `Index::open(vault.root().join(".vault/index.db"))` at startup, then `full_build` or `incremental` per the SD-6.1 lifecycle decision (missing/mismatched schema already forces the rebuild path inside `open`).
- After every `upsert_node`/`delete_node`/`attach_file` command: write the file via `chronos-core::Vault`, then `index.incremental(&vault)` (plan decision 3), then emit `vault_changed`.
- `list_nodes`, `get_node` (+ file read for body), `list_problems` map 1:1 onto the M0 commands.
- `reindex(full=true)` maps onto `full_build`.
