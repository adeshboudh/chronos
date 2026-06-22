//! Chronos domain crate: vault parsing, validation, EDTF dates, node model.
//! No SQLite, no Tauri — see docs/chronos_system_design.md SD-2.3.

pub mod edtf;
pub mod filters;
pub mod frontmatter;
pub mod lens;
pub mod model;
pub mod problem;
pub mod slug;
pub mod validate;
pub mod vault;

pub use edtf::{DateInput, Edtf, EdtfError, Precision, days_from_epoch, parse_input};
pub use filters::Filters;
pub use frontmatter::{ParseOutcome, parse_node, serialize_node};
pub use lens::Lens;
pub use model::{
    Claim, ClaimStatus, Concept, Confidence, Document, Draft, DraftClaim, DraftConcept,
    DraftDocument, DraftEntity, DraftEvent, Entity, EntityType, Event, EventDate, Extras, Kind,
    Link, Node, Relation, Slug,
};
pub use problem::{Problem, ProblemCode, Severity};
pub use slug::{dedupe, slugify};
pub use vault::{ScanEntry, Vault, VaultConfig};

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
        assert_type::<crate::Filters>();
        assert_type::<crate::Lens>();
    }
}
