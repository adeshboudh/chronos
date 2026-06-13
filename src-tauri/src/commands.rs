use chronos_core::model::Kind;
use chronos_core::Problem;
use chronos_index::{Filters, IndexReport, NodeSummary, Page};
use tauri::State;

use crate::dto::{assemble, NodeDetail};
use crate::error::ApiError;
use crate::state::VaultHandle;

// ── inner fns (testable) ─────────────────────────────────────────────────────

pub fn list_nodes_impl(
    h: &VaultHandle,
    kind: Option<String>,
    filters: Option<Filters>,
    limit: Option<i64>,
    offset: Option<i64>,
) -> Result<Page<NodeSummary>, ApiError> {
    let kind = kind.as_deref().and_then(Kind::from_str);
    let filters = filters.unwrap_or_default();
    let limit = limit.unwrap_or(200);
    let offset = offset.unwrap_or(0);
    let index = h.index.lock().unwrap();
    Ok(index.list_nodes(kind, &filters, limit, offset)?)
}

pub fn get_node_impl(h: &VaultHandle, id: String) -> Result<NodeDetail, ApiError> {
    let vault = h.vault.lock().unwrap();
    let index = h.index.lock().unwrap();
    assemble(&vault, &index, &id)?.ok_or(ApiError::NotFound { id })
}

pub fn list_problems_impl(h: &VaultHandle) -> Result<Vec<Problem>, ApiError> {
    Ok(h.index.lock().unwrap().list_problems()?)
}

pub fn reindex_impl(h: &VaultHandle, full: bool) -> Result<IndexReport, ApiError> {
    let vault = h.vault.lock().unwrap();
    let mut index = h.index.lock().unwrap();
    Ok(if full { index.full_build(&vault)? } else { index.incremental(&vault)? })
}

// ── tauri commands ────────────────────────────────────────────────────────────

#[tauri::command]
#[specta::specta]
pub fn list_nodes(
    state: State<'_, VaultHandle>,
    kind: Option<String>,
    filters: Option<Filters>,
    limit: Option<i64>,
    offset: Option<i64>,
) -> Result<Page<NodeSummary>, ApiError> {
    list_nodes_impl(&state, kind, filters, limit, offset)
}

#[tauri::command]
#[specta::specta]
pub fn get_node(state: State<'_, VaultHandle>, id: String) -> Result<NodeDetail, ApiError> {
    get_node_impl(&state, id)
}

#[tauri::command]
#[specta::specta]
pub fn list_problems(state: State<'_, VaultHandle>) -> Result<Vec<Problem>, ApiError> {
    list_problems_impl(&state)
}

#[tauri::command]
#[specta::specta]
pub fn reindex(state: State<'_, VaultHandle>, full: bool) -> Result<IndexReport, ApiError> {
    reindex_impl(&state, full)
}

// ── tests ─────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::VaultHandle;

    fn make_handle(files: &[(&str, &str)]) -> (tempfile::TempDir, VaultHandle) {
        let dir = tempfile::tempdir().unwrap();
        let h = VaultHandle::bootstrap(dir.path().to_path_buf()).unwrap();
        {
            let v = h.vault.lock().unwrap();
            for (rel, content) in files {
                let full = v.root().join(rel);
                std::fs::create_dir_all(full.parent().unwrap()).unwrap();
                std::fs::write(full, content).unwrap();
            }
            h.index.lock().unwrap().full_build(&v).unwrap();
        }
        (dir, h)
    }

    #[test]
    fn list_nodes_returns_indexed_events() {
        let (_d, h) = make_handle(&[(
            "events/a.md",
            "---\nkind: event\ntitle: A\ndate: 2000\n---\n",
        )]);
        let page = list_nodes_impl(&h, None, None, None, None).unwrap();
        assert_eq!(page.total, 1);
        assert_eq!(page.items[0].id, "a");
    }

    #[test]
    fn list_nodes_filters_by_kind() {
        let (_d, h) = make_handle(&[
            ("events/e.md", "---\nkind: event\ntitle: E\ndate: 2000\n---\n"),
            ("documents/d.md", "---\nkind: document\ntitle: D\n---\n"),
        ]);
        let page =
            list_nodes_impl(&h, Some("event".into()), None, None, None).unwrap();
        assert_eq!(page.total, 1);
        assert_eq!(page.items[0].kind, "event");
    }

    #[test]
    fn get_node_unknown_returns_not_found() {
        let (_d, h) = make_handle(&[]);
        let err = get_node_impl(&h, "ghost".into()).unwrap_err();
        assert!(matches!(err, crate::error::ApiError::NotFound { .. }));
    }

    #[test]
    fn reindex_runs_incremental() {
        let (_d, h) = make_handle(&[(
            "events/a.md",
            "---\nkind: event\ntitle: A\ndate: 2000\n---\n",
        )]);
        let report = reindex_impl(&h, false).unwrap();
        // incremental on already-indexed vault: 0 removed
        assert_eq!(report.removed, 0);
    }
}
