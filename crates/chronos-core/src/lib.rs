//! Chronos domain crate: vault parsing, validation, EDTF dates, node model.
//! No SQLite, no Tauri — see docs/chronos_system_design.md SD-2.3.

pub mod edtf;
pub mod frontmatter;
pub mod model;
pub mod problem;
pub mod slug;
pub mod validate;
pub mod vault;

pub use edtf::{days_from_epoch, parse_input, DateInput, Edtf, EdtfError, Precision};
pub use frontmatter::{parse_node, serialize_node, ParseOutcome};
pub use model::{
    Claim, ClaimStatus, Concept, Confidence, Document, Entity, EntityType, Event, EventDate,
    Extras, Kind, Link, Node, Relation,
};
pub use problem::{Problem, ProblemCode, Severity};
pub use slug::{dedupe, slugify};
pub use vault::{ScanEntry, Vault, VaultConfig};
