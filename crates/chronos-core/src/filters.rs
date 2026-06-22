//! Shared filter payload (SD-6.3): used by `list_nodes` / `query_timeline` /
//! `search` (chronos-index) and persisted by a Lens (`lens.rs`). Lives in
//! core, not chronos-index, so the lens file-IO (which must live in vault.rs
//! per the file-structure rule) can reference it without a circular crate
//! dependency.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct Filters {
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub entities: Vec<String>,
    #[serde(default)]
    pub concepts: Vec<String>,
}
