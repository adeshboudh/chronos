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
