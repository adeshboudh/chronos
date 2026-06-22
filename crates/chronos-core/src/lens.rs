//! Lens type (SD-8.6, vision §10.2): persisted filter state + a view. File
//! IO lives on `Vault` (vault.rs) — this module only defines the shape, per
//! the rule that vault.rs is the sole filesystem-touching module.

use serde::{Deserialize, Serialize};

use crate::filters::Filters;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct Lens {
    pub name: String,
    pub filters: Filters,
    pub view: String,
}
