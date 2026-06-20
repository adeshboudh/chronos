//! DDL and index-schema versioning: mismatch ⇒ drop and full rebuild (SD-6.1).

use std::path::Path;

use rusqlite::{Connection, OptionalExtension};

/// Bump on any DDL change; there are no index migrations (SD-6.1).
pub const INDEX_SCHEMA_VERSION: i64 = 2;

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
    mtime        INTEGER NOT NULL,
    size         INTEGER NOT NULL DEFAULT 0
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
