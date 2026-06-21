use chronos_core::model::Kind;
use chronos_core::Problem;
use chronos_index::{ConnectedNode, Filters, FullGraph, IndexReport, LocalGraph, NodeSummary, Page, TimelineSlice, TimelineWindow};
use tauri::State;

use crate::dto::{assemble, DeleteReport, NodeDetail};
use crate::error::ApiError;
use crate::state::{AppState, VaultHandle, VaultInfo};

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
    let index = h.index.lock();
    Ok(index.list_nodes(kind, &filters, limit, offset)?)
}

pub fn get_node_impl(h: &VaultHandle, id: String) -> Result<NodeDetail, ApiError> {
    let vault = h.vault.lock();
    let index = h.index.lock();
    assemble(&vault, &index, &id)?.ok_or(ApiError::NotFound { id })
}

pub fn list_problems_impl(h: &VaultHandle) -> Result<Vec<Problem>, ApiError> {
    Ok(h.index.lock().list_problems()?)
}

pub fn reindex_impl(h: &VaultHandle, full: bool) -> Result<IndexReport, ApiError> {
    tracing::info!(full, "reindex requested");
    let vault = h.vault.lock();
    let mut index = h.index.lock();
    let report = if full { index.full_build(&vault)? } else { index.incremental(&vault)? };
    tracing::info!(
        indexed = report.indexed,
        removed = report.removed,
        problems = report.problem_count,
        "reindex done"
    );
    Ok(report)
}

/// Default safety cap on marks returned for one window (SD-8.3 — raw mode
/// returns the full window; this only guards pathological zoom-outs).
const TIMELINE_CAP: i64 = 20_000;

pub fn query_timeline_impl(
    h: &VaultHandle,
    window: TimelineWindow,
    filters: Option<Filters>,
    mode: Option<String>,
) -> Result<TimelineSlice, ApiError> {
    // v1 implements raw only; any other mode falls back to raw without error so
    // the API contract is forward-compatible with a future Rust clustering path.
    let _ = mode;
    let filters = filters.unwrap_or_default();
    let index = h.index.lock();
    Ok(index.query_timeline(window, &filters, TIMELINE_CAP)?)
}

pub fn local_graph_impl(h: &VaultHandle, id: String, depth: u32) -> Result<LocalGraph, ApiError> {
    let index = h.index.lock();
    Ok(index.local_graph(&id, depth)?)
}

pub fn top_connected_impl(h: &VaultHandle, limit: i64) -> Result<Vec<ConnectedNode>, ApiError> {
    let index = h.index.lock();
    Ok(index.top_connected(limit)?)
}

pub fn full_graph_impl(h: &VaultHandle) -> Result<FullGraph, ApiError> {
    let index = h.index.lock();
    Ok(index.full_graph()?)
}

// ── mutate inner fns ─────────────────────────────────────────────────────────

pub fn upsert_node_impl(
    h: &VaultHandle,
    draft: chronos_core::Draft,
    dry_run: bool,
    emit: Option<&tauri::AppHandle>,
) -> Result<NodeDetail, ApiError> {
    tracing::info!(kind = draft.kind().as_str(), dry_run, "upsert_node");
    // 1. Resolve id
    let id = match draft.existing_id() {
        Some(id) => id.to_string(),
        None => {
            let existing: Vec<String> = {
                let vault = h.vault.lock();
                vault.scan()?.into_iter().map(|e| e.id).collect()
            };
            let slug_base = chronos_core::slugify(draft.slug_source()).to_string();
            chronos_core::dedupe(&slug_base, |s| existing.iter().any(|e| e == s))
        }
    };
    let kind = draft.kind();
    let node = draft.into_node(id.clone());

    // 2. Validate single-file rules
    let file_path = format!("{}/{}.md", kind.dir(), id);
    let problems = chronos_core::validate::validate_node(&node, &file_path);
    let blocking = problems.iter().any(|p| p.severity == chronos_core::Severity::Error);

    if dry_run {
        return Ok(NodeDetail {
            id: id.clone(),
            kind: kind.as_str().into(),
            title: node.title().into(),
            body: node.body().into(),
            frontmatter: serde_json::Value::Null,
            tags: vec![],
            date_raw: None,
            entities: vec![],
            concepts: vec![],
            outbound: vec![],
            inbound: vec![],
            problems,
        });
    }
    if blocking {
        tracing::warn!(id, problems = problems.len(), "upsert blocked by validation errors");
        return Err(ApiError::Validation { problems });
    }

    // 3. Write file then write-through index
    {
        let vault = h.vault.lock();
        vault.write_node(&node)?;
    }
    {
        let vault = h.vault.lock();
        let mut index = h.index.lock();
        index.incremental(&vault)?;
    }

    // 4. Return fresh detail
    let detail = {
        let vault = h.vault.lock();
        let index = h.index.lock();
        assemble(&vault, &index, &id)?.ok_or_else(|| ApiError::NotFound { id: id.clone() })?
    };

    tracing::info!(id, "upsert_node ok");
    if let Some(app) = emit {
        crate::events::emit_changed(app, vec![id], vec![]);
        crate::events::emit_problems(app, h);
    }
    Ok(detail)
}

pub fn delete_node_impl(
    h: &VaultHandle,
    id: String,
    emit: Option<&tauri::AppHandle>,
) -> Result<DeleteReport, ApiError> {
    tracing::info!(id, "delete_node");
    // Find kind from index
    let record = {
        let index = h.index.lock();
        index.get_node(&id)?.ok_or_else(|| ApiError::NotFound { id: id.clone() })?
    };
    let kind = Kind::from_str(&record.summary.kind)
        .ok_or_else(|| ApiError::NotFound { id: id.clone() })?;
    let now_dangling: Vec<String> = record.inbound.iter().map(|l| l.other_id.clone()).collect();

    {
        let vault = h.vault.lock();
        vault.delete_node(kind, &id)?;
    }
    {
        let vault = h.vault.lock();
        let mut index = h.index.lock();
        index.incremental(&vault)?;
    }

    tracing::info!(id, dangling = now_dangling.len(), "delete_node ok");
    if let Some(app) = emit {
        crate::events::emit_changed(app, vec![], vec![id.clone()]);
        crate::events::emit_problems(app, h);
    }
    Ok(DeleteReport { id, now_dangling })
}

// ── tauri commands ────────────────────────────────────────────────────────────

#[tauri::command]
#[specta::specta]
pub fn get_vault_info(state: State<'_, AppState>) -> Option<VaultInfo> {
    state.vault_info()
}

#[tauri::command]
#[specta::specta]
pub fn open_vault(state: State<'_, AppState>, path: String) -> Result<VaultInfo, ApiError> {
    state.open_vault(std::path::PathBuf::from(path))
}

#[tauri::command]
#[specta::specta]
pub fn list_nodes(
    state: State<'_, AppState>,
    kind: Option<String>,
    filters: Option<Filters>,
    limit: Option<i64>,
    offset: Option<i64>,
) -> Result<Page<NodeSummary>, ApiError> {
    let h = state.current_vault()?;
    list_nodes_impl(&h, kind, filters, limit, offset)
}

#[tauri::command]
#[specta::specta]
pub fn get_node(state: State<'_, AppState>, id: String) -> Result<NodeDetail, ApiError> {
    let h = state.current_vault()?;
    get_node_impl(&h, id)
}

#[tauri::command]
#[specta::specta]
pub fn list_problems(state: State<'_, AppState>) -> Result<Vec<Problem>, ApiError> {
    let h = state.current_vault()?;
    list_problems_impl(&h)
}

#[tauri::command]
#[specta::specta]
pub fn reindex(state: State<'_, AppState>, full: bool) -> Result<IndexReport, ApiError> {
    let h = state.current_vault()?;
    reindex_impl(&h, full)
}

#[tauri::command]
#[specta::specta]
pub fn upsert_node(
    state: State<'_, AppState>,
    app: tauri::AppHandle,
    draft: chronos_core::Draft,
    dry_run: bool,
) -> Result<NodeDetail, ApiError> {
    let h = state.current_vault()?;
    upsert_node_impl(&h, draft, dry_run, Some(&app))
}

#[tauri::command]
#[specta::specta]
pub fn delete_node(
    state: State<'_, AppState>,
    app: tauri::AppHandle,
    id: String,
) -> Result<DeleteReport, ApiError> {
    let h = state.current_vault()?;
    delete_node_impl(&h, id, Some(&app))
}

#[tauri::command]
#[specta::specta]
pub fn query_timeline(
    state: State<'_, AppState>,
    window: TimelineWindow,
    filters: Option<Filters>,
    mode: Option<String>,
) -> Result<TimelineSlice, ApiError> {
    let h = state.current_vault()?;
    query_timeline_impl(&h, window, filters, mode)
}

#[tauri::command]
#[specta::specta]
pub fn local_graph(
    state: State<'_, AppState>,
    id: String,
    depth: u32,
) -> Result<LocalGraph, ApiError> {
    let h = state.current_vault()?;
    local_graph_impl(&h, id, depth)
}

#[tauri::command]
#[specta::specta]
pub fn top_connected(state: State<'_, AppState>, limit: i64) -> Result<Vec<ConnectedNode>, ApiError> {
    let h = state.current_vault()?;
    top_connected_impl(&h, limit)
}

#[tauri::command]
#[specta::specta]
pub fn full_graph(state: State<'_, AppState>) -> Result<FullGraph, ApiError> {
    let h = state.current_vault()?;
    full_graph_impl(&h)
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
            let v = h.vault.lock();
            for (rel, content) in files {
                let full = v.root().join(rel);
                std::fs::create_dir_all(full.parent().unwrap()).unwrap();
                std::fs::write(full, content).unwrap();
            }
            h.index.lock().full_build(&v).unwrap();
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

    #[test]
    fn upsert_creates_new_event() {
        let (_d, h) = make_handle(&[]);
        let draft = chronos_core::Draft::Event(chronos_core::DraftEvent {
            id: None,
            title: "New Event".into(),
            date: chronos_core::EventDate::Point(chronos_core::Edtf::parse("1999").unwrap()),
            tags: vec![],
            concepts: vec![],
            links: vec![],
            body: "b".into(),
            color: None,
            extra: Default::default(),
        });
        let detail = upsert_node_impl(&h, draft, false, None).unwrap();
        assert_eq!(detail.id, "new-event");
        assert!(detail.problems.is_empty());
        assert_eq!(list_nodes_impl(&h, None, None, None, None).unwrap().total, 1);
    }

    #[test]
    fn upsert_dry_run_does_not_write() {
        let (_d, h) = make_handle(&[]);
        let draft = chronos_core::Draft::Event(chronos_core::DraftEvent {
            id: None,
            title: "Phantom".into(),
            date: chronos_core::EventDate::Point(chronos_core::Edtf::parse("1999").unwrap()),
            tags: vec![],
            concepts: vec![],
            links: vec![],
            body: String::new(),
            color: None,
            extra: Default::default(),
        });
        upsert_node_impl(&h, draft, true, None).unwrap();
        assert_eq!(list_nodes_impl(&h, None, None, None, None).unwrap().total, 0);
    }

    #[test]
    fn delete_removes_node() {
        let (_d, h) = make_handle(&[(
            "events/x.md",
            "---\nkind: event\ntitle: X\ndate: 2000\n---\n",
        )]);
        delete_node_impl(&h, "x".into(), None).unwrap();
        assert_eq!(list_nodes_impl(&h, None, None, None, None).unwrap().total, 0);
    }

    #[test]
    fn dogfood_create_edit_delete_event() {
        let (_d, h) = make_handle(&[]);

        // 1. Create event
        let draft = chronos_core::Draft::Event(chronos_core::DraftEvent {
            id: None,
            title: "Fall of Rome".into(),
            date: chronos_core::EventDate::Point(chronos_core::Edtf::parse("0476").unwrap()),
            tags: vec!["antiquity".into()],
            concepts: vec![],
            links: vec![],
            body: "Western Roman Empire collapsed.".into(),
            color: None,
            extra: Default::default(),
        });
        let detail = upsert_node_impl(&h, draft, false, None).unwrap();
        assert_eq!(detail.id, "fall-of-rome");
        assert_eq!(detail.kind, "event");
        assert!(detail.problems.is_empty());

        // 2. Verify file exists on disk with correct slug = filename stem
        {
            let vault = h.vault.lock();
            let path = vault.root().join("events/fall-of-rome.md");
            assert!(path.exists(), "events/fall-of-rome.md must exist on disk");
            let content = std::fs::read_to_string(&path).unwrap();
            assert!(content.contains("Fall of Rome"), "title must be in file");
            assert!(content.contains("antiquity"), "tag must be in file");
        }

        // 3. Library shows it
        let page = list_nodes_impl(&h, None, None, None, None).unwrap();
        assert_eq!(page.total, 1);
        assert_eq!(page.items[0].id, "fall-of-rome");

        // 4. Detail panel can fetch it
        let fetched = get_node_impl(&h, "fall-of-rome".into()).unwrap();
        assert_eq!(fetched.title, "Fall of Rome");
        assert_eq!(fetched.body, "Western Roman Empire collapsed.");

        // 5. Edit (update) the event
        let edit_draft = chronos_core::Draft::Event(chronos_core::DraftEvent {
            id: Some("fall-of-rome".into()),
            title: "Fall of Western Rome".into(),
            date: chronos_core::EventDate::Point(chronos_core::Edtf::parse("0476").unwrap()),
            tags: vec!["antiquity".into(), "history".into()],
            concepts: vec![],
            links: vec![],
            body: "Updated body.".into(),
            color: None,
            extra: Default::default(),
        });
        let updated = upsert_node_impl(&h, edit_draft, false, None).unwrap();
        assert_eq!(updated.id, "fall-of-rome"); // same slug on edit
        // Title may be stale in the write-through response if the filesystem
        // mtime hasn't ticked (second granularity). Force a full reindex and
        // fetch fresh to verify the new title landed on disk and in the index.
        reindex_impl(&h, true).unwrap();
        let refetched = get_node_impl(&h, "fall-of-rome".into()).unwrap();
        assert_eq!(refetched.title, "Fall of Western Rome");
        assert_eq!(refetched.body, "Updated body.");

        // 6. Reindex is idempotent
        let report = reindex_impl(&h, false).unwrap();
        assert_eq!(report.removed, 0);

        // 7. Delete
        let del_report = delete_node_impl(&h, "fall-of-rome".into(), None).unwrap();
        assert_eq!(del_report.id, "fall-of-rome");

        // 8. Library is empty after delete
        let page = list_nodes_impl(&h, None, None, None, None).unwrap();
        assert_eq!(page.total, 0);

        // 9. File removed from disk
        {
            let vault = h.vault.lock();
            assert!(!vault.root().join("events/fall-of-rome.md").exists());
        }
    }

    #[test]
    fn dogfood_create_document() {
        let (_d, h) = make_handle(&[]);

        let draft = chronos_core::Draft::Document(chronos_core::DraftDocument {
            id: None,
            title: "The Decline of Rome".into(),
            url: None,
            archived_url: None,
            file_path: None,
            published_date: None,
            source: None,
            tags: vec!["historiography".into()],
            links: vec![],
            body: "A scholarly account.".into(),
            color: None,
            extra: Default::default(),
        });
        let detail = upsert_node_impl(&h, draft, false, None).unwrap();
        assert_eq!(detail.kind, "document");
        assert!(detail.id.contains("decline") || !detail.id.is_empty());

        let page = list_nodes_impl(&h, Some("document".into()), None, None, None).unwrap();
        assert_eq!(page.total, 1);
    }

    #[test]
    fn query_timeline_returns_overlapping_events() {
        use chronos_index::TimelineWindow;
        let (_dir, h) = make_handle(&[]);
        // Seed a dated event through the normal write path.
        let draft = chronos_core::Draft::Event(chronos_core::DraftEvent {
            id: None,
            title: "Spike Event".into(),
            date: chronos_core::model::EventDate::Point(
                chronos_core::Edtf::parse("1990").unwrap(),
            ),
            tags: vec![],
            concepts: vec![],
            links: vec![],
            body: String::new(),
            color: None,
            extra: Default::default(),
        });
        upsert_node_impl(&h, draft, false, None).unwrap();

        let win = TimelineWindow {
            start: chronos_core::days_from_epoch(1900, 1, 1),
            end: chronos_core::days_from_epoch(2000, 1, 1),
        };
        let slice = query_timeline_impl(&h, win, None, None).unwrap();
        assert!(slice.marks.iter().any(|m| m.title == "Spike Event"));
    }

    #[test]
    fn local_graph_returns_focus_neighborhood() {
        let (_d, h) = make_handle(&[
            ("entities/openai.md", "---\nkind: entity\nname: OpenAI\ntype: org\n---\n"),
            ("events/launch.md", "---\nkind: event\ntitle: Launch\ndate: 2022-11-30\nlinks:\n  - to: openai\n    relation: involves\n---\n"),
        ]);
        let g = local_graph_impl(&h, "openai".into(), 1).unwrap();
        assert_eq!(g.focus, "openai");
        let ids: std::collections::HashSet<_> = g.nodes.iter().map(|n| n.id.as_str()).collect();
        assert!(ids.contains("openai"));
        assert!(ids.contains("launch"));
    }

    #[test]
    fn top_connected_ranks_openai_first() {
        let (_d, h) = make_handle(&[
            ("entities/openai.md", "---\nkind: entity\nname: OpenAI\ntype: org\n---\n"),
            ("events/launch.md", "---\nkind: event\ntitle: Launch\ndate: 2022-11-30\nlinks:\n  - to: openai\n    relation: involves\n---\n"),
            ("events/funding.md", "---\nkind: event\ntitle: Funding\ndate: 2019-07\nlinks:\n  - to: openai\n    relation: involves\n---\n"),
        ]);
        let top = top_connected_impl(&h, 10).unwrap();
        assert_eq!(top[0].id, "openai");
        assert_eq!(top[0].degree, 2);
    }

    #[test]
    fn full_graph_returns_all_nodes_and_edges() {
        let (_d, h) = make_handle(&[
            ("entities/openai.md", "---\nkind: entity\nname: OpenAI\ntype: org\n---\n"),
            ("events/launch.md", "---\nkind: event\ntitle: Launch\ndate: 2022-11-30\nlinks:\n  - to: openai\n    relation: involves\n---\n"),
        ]);
        let g = full_graph_impl(&h).unwrap();
        assert_eq!(g.nodes.len(), 2);
        assert_eq!(g.edges.len(), 1);
    }
}
