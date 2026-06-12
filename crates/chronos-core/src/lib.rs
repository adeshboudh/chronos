//! Chronos domain crate: vault parsing, validation, EDTF dates, node model.
//! No SQLite, no Tauri — see docs/chronos_system_design.md SD-2.3.

pub mod edtf;
pub mod frontmatter;
pub mod model;
pub mod problem;
pub mod slug;
pub mod validate;
pub mod vault;
