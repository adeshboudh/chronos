use chronos_core::vault::Vault;
use chronos_core::Problem;
use chronos_index::{Index, ResolvedLink};

use crate::error::ApiError;

#[derive(Debug, serde::Serialize, specta::Type)]
pub struct NodeDetail {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub body: String,
    /// Node fields serialized as JSON (for form hydration).
    pub frontmatter: serde_json::Value,
    /// Tags array (separate from meta for easy form hydration).
    pub tags: Vec<String>,
    /// Raw date string: point = EDTF string, range = "start/end" or "start/.." (for events only).
    pub date_raw: Option<String>,
    pub entities: Vec<String>,
    pub concepts: Vec<String>,
    pub outbound: Vec<ResolvedLink>,
    pub inbound: Vec<ResolvedLink>,
    pub problems: Vec<Problem>,
}

#[derive(Debug, serde::Serialize, specta::Type)]
pub struct DeleteReport {
    pub id: String,
    /// IDs whose inbound links now dangle.
    pub now_dangling: Vec<String>,
}

#[derive(Debug, serde::Serialize, specta::Type)]
pub struct RenameReport {
    pub old_id: String,
    pub new_id: String,
    /// Count of individual references rewritten across referrer files (SD-5.6).
    pub refs_rewritten: u32,
    /// Referrer files whose frontmatter was rewritten (excludes the renamed file).
    pub files_touched: Vec<String>,
}

/// Merge parsed file (body + frontmatter) with the index record (links + problems).
/// Returns None if `id` is not in the index (node doesn't exist or failed to parse).
pub fn assemble(vault: &Vault, index: &Index, id: &str) -> Result<Option<NodeDetail>, ApiError> {
    let record = match index.get_node(id)? {
        Some(r) => r,
        None => return Ok(None),
    };

    // Find the scan entry to read the file.
    let entry = vault
        .scan()?
        .into_iter()
        .find(|e| e.id == id)
        .ok_or_else(|| ApiError::NotFound { id: id.to_string() })?;
    let outcome = vault.read_node(&entry)?;

    let body = match &outcome.node {
        Some(node) => node.body().to_string(),
        None => String::new(),
    };

    Ok(Some(NodeDetail {
        id: record.summary.id,
        kind: record.summary.kind,
        title: record.summary.title,
        body,
        frontmatter: record.summary.meta,
        tags: record.summary.tags,
        date_raw: record.summary.date_raw,
        entities: record.entities,
        concepts: record.concepts,
        outbound: record.outbound,
        inbound: record.inbound,
        problems: record.problems,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use chronos_core::vault::Vault;
    use chronos_index::Index;

    fn fixture() -> (tempfile::TempDir, Vault, Index) {
        let dir = tempfile::tempdir().unwrap();
        let vault = Vault::init(dir.path()).unwrap();
        std::fs::create_dir_all(dir.path().join("events")).unwrap();
        std::fs::write(
            dir.path().join("events/launch.md"),
            "---\nkind: event\ntitle: Launch\ndate: 2022-11-30\ntags: [ai]\n---\nbody here",
        )
        .unwrap();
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
