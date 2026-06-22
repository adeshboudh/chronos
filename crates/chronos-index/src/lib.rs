//! SQLite index over the vault: a rebuildable cache, never authoritative (SD-6).
//! Depends on chronos-core; reads vault files, never writes them (SD-2.3).

pub mod indexer;
pub mod queries;
pub mod schema;

pub use indexer::{FileRecord, IndexReport};
pub use queries::{ConnectedNode, Filters, FullGraph, GraphEdge, GraphNode, LocalGraph, NodeRecord, NodeSummary, Page, ResolvedLink, SearchHit, TimelineSlice, TimelineWindow};
pub use schema::{INDEX_SCHEMA_VERSION, Index, IndexError};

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
        assert_type::<crate::LocalGraph>();
        assert_type::<crate::GraphNode>();
        assert_type::<crate::GraphEdge>();
        assert_type::<crate::ConnectedNode>();
        assert_type::<crate::SearchHit>();
    }
}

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
