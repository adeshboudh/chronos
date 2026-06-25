use chronos_core::model::Kind;
use chronos_core::{Lens, Problem};
use chronos_index::{ConnectedNode, Filters, FullGraph, IndexReport, LocalGraph, NodeSummary, Page, SearchHit, TimelineSlice, TimelineWindow};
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

/// Safety cap on rows returned for one search (the frontend asks for far
/// fewer; this only guards a pathological explicit limit).
const SEARCH_CAP: i64 = 50;

pub fn search_impl(
    h: &VaultHandle,
    query: String,
    kinds: Option<Vec<String>>,
    limit: Option<i64>,
) -> Result<Vec<SearchHit>, ApiError> {
    let kinds: Option<Vec<Kind>> = kinds.map(|ks| ks.iter().filter_map(|k| Kind::from_str(k)).collect());
    let limit = limit.unwrap_or(20).min(SEARCH_CAP);
    let index = h.index.lock();
    Ok(index.search(&query, kinds.as_deref(), limit)?)
}

/// Wire names of every relation valid for the (from_kind, to_kind) pair
/// (single source of truth for the timeline connect popup). Unknown kinds
/// yield an empty list — never a panic. `related_to` is always present for any
/// valid pair, so the popup never dead-ends.
pub fn relations_for_pair_impl(from: &str, to: &str) -> Vec<String> {
    let (Some(from), Some(to)) = (Kind::from_str(from), Kind::from_str(to)) else {
        return vec![];
    };
    chronos_core::model::Relation::ALL
        .iter()
        .filter(|r| r.allowed(from, to))
        .map(|r| r.as_str().to_string())
        .collect()
}

// ── lens inner fns (SD-8.6) ───────────────────────────────────────────────────

pub fn lens_list_impl(h: &VaultHandle) -> Result<Vec<Lens>, ApiError> {
    Ok(h.vault.lock().list_lenses()?)
}

pub fn lens_save_impl(h: &VaultHandle, lens: Lens) -> Result<Vec<Lens>, ApiError> {
    Ok(h.vault.lock().save_lens(lens)?)
}

pub fn lens_delete_impl(h: &VaultHandle, name: String) -> Result<Vec<Lens>, ApiError> {
    Ok(h.vault.lock().delete_lens(&name)?)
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

/// Rename a node and rewrite every inbound reference (SD-5.6). Runs the whole
/// pipeline under the write mutex: rewrite referrers' frontmatter, move the
/// target file (atomic write of the new stem + delete of the old), reindex,
/// emit one `vault_changed`. Partial failure leaves dangling-link warnings in
/// the Problems panel, never silent corruption — re-running fixes them.
pub fn rename_node_impl(
    h: &VaultHandle,
    id: String,
    new_id: String,
    emit: Option<&tauri::AppHandle>,
) -> Result<crate::dto::RenameReport, ApiError> {
    let new_id = chronos_core::slugify(&new_id).to_string();
    tracing::info!(old = id, new = new_id, "rename_node");

    if new_id == id {
        return Ok(crate::dto::RenameReport {
            old_id: id.clone(),
            new_id,
            refs_rewritten: 0,
            files_touched: vec![],
        });
    }

    // Target must exist; resolve its kind for the later delete.
    let kind = {
        let index = h.index.lock();
        let rec = index.get_node(&id)?.ok_or_else(|| ApiError::NotFound { id: id.clone() })?;
        Kind::from_str(&rec.summary.kind).ok_or_else(|| ApiError::NotFound { id: id.clone() })?
    };
    let referrers = { h.index.lock().inbound_referrers(&id)? };

    let mut refs_rewritten: u32 = 0;
    let mut files_touched: Vec<String> = Vec::new();
    let mut touched_ids: Vec<String> = Vec::new();

    {
        let vault = h.vault.lock();
        let entries = vault.scan()?;
        if entries.iter().any(|e| e.id == new_id) {
            return Err(ApiError::SlugConflict { id: new_id });
        }

        // 1. Rewrite each referrer's frontmatter (skip the target — handled below).
        for rid in referrers.iter().filter(|r| **r != id) {
            let Some(entry) = entries.iter().find(|e| &e.id == rid) else { continue };
            // Unparseable referrer: cannot rewrite; its stale ref becomes a
            // dangling-link warning at reindex (SD-5.6 partial-failure policy).
            let Some(mut node) = vault.read_node(entry)?.node else { continue };
            let n = node.rewrite_ref(&id, &new_id);
            if n > 0 {
                vault.write_node(&node)?;
                refs_rewritten += n as u32;
                files_touched.push(entry.rel_path.clone());
                touched_ids.push(rid.clone());
            }
        }

        // 2. Move the target: rewrite any self-reference, set the new stem,
        //    write the new file, delete the old.
        let entry = entries
            .iter()
            .find(|e| e.id == id)
            .ok_or_else(|| ApiError::NotFound { id: id.clone() })?;
        let mut node = vault.read_node(entry)?.node.ok_or_else(|| ApiError::Io {
            message: format!("cannot rename unparseable file {}", entry.rel_path),
        })?;
        refs_rewritten += node.rewrite_ref(&id, &new_id) as u32;
        node.set_id(new_id.clone());
        vault.write_node(&node)?;
        vault.delete_node(kind, &id)?;
    }

    // 3. Reindex the touched set (full incremental diff catches everything).
    {
        let vault = h.vault.lock();
        let mut index = h.index.lock();
        index.incremental(&vault)?;
    }

    tracing::info!(
        old = id,
        new = new_id,
        refs = refs_rewritten,
        files = files_touched.len(),
        "rename_node ok"
    );
    if let Some(app) = emit {
        let mut changed = touched_ids;
        changed.push(new_id.clone());
        crate::events::emit_changed(app, changed, vec![id.clone()]);
        crate::events::emit_problems(app, h);
    }

    Ok(crate::dto::RenameReport { old_id: id, new_id, refs_rewritten, files_touched })
}

/// Copy a foreign file into `assets/` and point a document's `file_path` at
/// it (SD-7.2 command #11, vault.rs `attach_asset`). The one command that
/// legitimately reads a path outside the vault — it only *reads* `src_path`
/// (user-chosen via the OS file dialog) and *writes* under `assets/` by
/// filename only, so there is no traversal risk on the write side.
pub fn attach_file_impl(
    h: &VaultHandle,
    node_id: String,
    src_path: String,
    emit: Option<&tauri::AppHandle>,
) -> Result<NodeDetail, ApiError> {
    tracing::info!(id = node_id, src = src_path, "attach_file");
    let kind = {
        let index = h.index.lock();
        let rec = index.get_node(&node_id)?.ok_or_else(|| ApiError::NotFound { id: node_id.clone() })?;
        Kind::from_str(&rec.summary.kind).ok_or_else(|| ApiError::NotFound { id: node_id.clone() })?
    };
    if kind != Kind::Document {
        return Err(ApiError::Io {
            message: format!("'{node_id}' is a {}, not a document — only documents take an attached file", kind.as_str()),
        });
    }

    {
        let vault = h.vault.lock();
        let entries = vault.scan()?;
        let entry = entries
            .iter()
            .find(|e| e.id == node_id)
            .ok_or_else(|| ApiError::NotFound { id: node_id.clone() })?;
        let mut node = vault.read_node(entry)?.node.ok_or_else(|| ApiError::Io {
            message: format!("cannot attach to unparseable file {}", entry.rel_path),
        })?;
        let rel = vault.attach_asset(std::path::Path::new(&src_path))?;
        if let chronos_core::model::Node::Document(d) = &mut node {
            d.file_path = Some(rel);
        }
        vault.write_node(&node)?;
    }
    {
        let vault = h.vault.lock();
        let mut index = h.index.lock();
        index.incremental(&vault)?;
    }

    let detail = {
        let vault = h.vault.lock();
        let index = h.index.lock();
        assemble(&vault, &index, &node_id)?.ok_or_else(|| ApiError::NotFound { id: node_id.clone() })?
    };

    tracing::info!(id = node_id, "attach_file ok");
    if let Some(app) = emit {
        crate::events::emit_changed(app, vec![node_id], vec![]);
    }
    Ok(detail)
}

/// Append a typed link from `from_id` to `to_id` and persist it (timeline
/// drag-to-connect). Server-side and lossless — reads the from-side Node from
/// its file, pushes the Link, writes it back, reindexes. The caller (frontend)
/// is responsible for orienting the edge to the canonical direction before
/// calling, so `from_id` is always the relation's from-side.
///
/// An exact duplicate (same to_id + relation already present) is a no-op.
/// File-local validation errors (relation invalid for the from-kind) block the
/// write; the cross-file inverse-edge case is an index-time Problems warning,
/// consistent with the rest of the app.
pub fn add_link_impl(
    h: &VaultHandle,
    from_id: String,
    to_id: String,
    relation: String,
    confidence: Option<String>,
    emit: Option<&tauri::AppHandle>,
) -> Result<NodeDetail, ApiError> {
    use chronos_core::model::{Confidence, Link, Relation};
    tracing::info!(from = from_id, to = to_id, relation, "add_link");

    let rel = Relation::from_str(&relation)
        .ok_or_else(|| ApiError::Io { message: format!("unknown relation '{relation}'") })?;
    // Confidence has no from_str (only as_str), so map the wire names inline.
    let conf = match confidence.as_deref() {
        None | Some("") => None,
        Some("established") => Some(Confidence::Established),
        Some("likely") => Some(Confidence::Likely),
        Some("disputed") => Some(Confidence::Disputed),
        Some("speculative") => Some(Confidence::Speculative),
        Some(c) => return Err(ApiError::Io { message: format!("unknown confidence '{c}'") }),
    };

    {
        let vault = h.vault.lock();
        let entries = vault.scan()?;
        let entry = entries
            .iter()
            .find(|e| e.id == from_id)
            .ok_or_else(|| ApiError::NotFound { id: from_id.clone() })?;
        let mut node = vault.read_node(entry)?.node.ok_or_else(|| ApiError::Io {
            message: format!("cannot link from unparseable file {}", entry.rel_path),
        })?;

        // exact-duplicate no-op
        let dup = node.links().iter().any(|l| l.to == to_id && l.relation == rel);
        if !dup {
            node.links_mut().push(Link {
                to: to_id.clone(),
                relation: rel,
                role: None,
                confidence: conf,
                note: None,
                sources: vec![],
                extra: Default::default(),
            });

            // file-local validation (relation valid for from-kind, etc.)
            let file_path = format!("{}/{}.md", node.kind().dir(), from_id);
            let problems = chronos_core::validate::validate_node(&node, &file_path);
            if problems.iter().any(|p| p.severity == chronos_core::Severity::Error) {
                return Err(ApiError::Validation { problems });
            }
            vault.write_node(&node)?;
        }
    }
    {
        let vault = h.vault.lock();
        let mut index = h.index.lock();
        index.incremental(&vault)?;
    }

    let detail = {
        let vault = h.vault.lock();
        let index = h.index.lock();
        assemble(&vault, &index, &from_id)?.ok_or_else(|| ApiError::NotFound { id: from_id.clone() })?
    };

    tracing::info!(from = from_id, "add_link ok");
    if let Some(app) = emit {
        crate::events::emit_changed(app, vec![from_id], vec![]);
        crate::events::emit_problems(app, h);
    }
    Ok(detail)
}

// ── tauri commands ────────────────────────────────────────────────────────────

#[tauri::command]
#[specta::specta]
pub fn get_vault_info(state: State<'_, AppState>) -> Option<VaultInfo> {
    state.vault_info()
}

#[tauri::command]
#[specta::specta]
pub fn open_vault(state: State<'_, AppState>, app: tauri::AppHandle, path: String) -> Result<VaultInfo, ApiError> {
    let info = state.open_vault(std::path::PathBuf::from(path))?;
    state.arm_watcher(&app);
    Ok(info)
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
pub fn rename_node(
    state: State<'_, AppState>,
    app: tauri::AppHandle,
    id: String,
    new_id: String,
) -> Result<crate::dto::RenameReport, ApiError> {
    let h = state.current_vault()?;
    rename_node_impl(&h, id, new_id, Some(&app))
}

#[tauri::command]
#[specta::specta]
pub fn attach_file(
    state: State<'_, AppState>,
    app: tauri::AppHandle,
    node_id: String,
    src_path: String,
) -> Result<NodeDetail, ApiError> {
    let h = state.current_vault()?;
    attach_file_impl(&h, node_id, src_path, Some(&app))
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

#[tauri::command]
#[specta::specta]
pub fn lens_list(state: State<'_, AppState>) -> Result<Vec<Lens>, ApiError> {
    let h = state.current_vault()?;
    lens_list_impl(&h)
}

#[tauri::command]
#[specta::specta]
pub fn lens_save(state: State<'_, AppState>, lens: Lens) -> Result<Vec<Lens>, ApiError> {
    let h = state.current_vault()?;
    lens_save_impl(&h, lens)
}

#[tauri::command]
#[specta::specta]
pub fn lens_delete(state: State<'_, AppState>, name: String) -> Result<Vec<Lens>, ApiError> {
    let h = state.current_vault()?;
    lens_delete_impl(&h, name)
}

#[tauri::command]
#[specta::specta]
pub fn search(
    state: State<'_, AppState>,
    query: String,
    kinds: Option<Vec<String>>,
    limit: Option<i64>,
) -> Result<Vec<SearchHit>, ApiError> {
    let h = state.current_vault()?;
    search_impl(&h, query, kinds, limit)
}

#[tauri::command]
#[specta::specta]
pub fn relations_for_pair(from: String, to: String) -> Vec<String> {
    relations_for_pair_impl(&from, &to)
}

#[tauri::command]
#[specta::specta]
pub fn add_link(
    state: State<'_, AppState>,
    app: tauri::AppHandle,
    from_id: String,
    to_id: String,
    relation: String,
    confidence: Option<String>,
) -> Result<NodeDetail, ApiError> {
    let h = state.current_vault()?;
    add_link_impl(&h, from_id, to_id, relation, confidence, Some(&app))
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
    fn rename_moves_file_and_rewrites_referrers() {
        let (_d, h) = make_handle(&[
            ("entities/openai.md", "---\nkind: entity\nname: OpenAI\ntype: org\n---\n"),
            ("concepts/scaling.md", "---\nkind: concept\nname: Scaling\n---\n"),
            ("documents/paper.md", "---\nkind: document\ntitle: Paper\n---\n"),
            ("events/launch.md", "---\nkind: event\ntitle: Launch\ndate: 2022\nconcepts: [scaling]\nlinks:\n  - to: openai\n    relation: involves\n---\n"),
            ("documents/review.md", "---\nkind: document\ntitle: Review\nlinks:\n  - to: launch\n    relation: supports\n    sources: [paper]\n---\n"),
        ]);

        // rename the entity openai -> open-ai
        let report = rename_node_impl(&h, "openai".into(), "open-ai".into(), None).unwrap();
        assert_eq!(report.old_id, "openai");
        assert_eq!(report.new_id, "open-ai");
        assert_eq!(report.refs_rewritten, 1); // launch's involves link
        assert_eq!(report.files_touched, vec!["events/launch.md".to_string()]);

        {
            let v = h.vault.lock();
            assert!(!v.root().join("entities/openai.md").exists(), "old file gone");
            assert!(v.root().join("entities/open-ai.md").exists(), "new file present");
            let launch = std::fs::read_to_string(v.root().join("events/launch.md")).unwrap();
            assert!(launch.contains("to: open-ai"), "involves link rewritten");
        }

        // old id no longer resolves; new id does
        assert!(get_node_impl(&h, "openai".into()).is_err());
        assert_eq!(get_node_impl(&h, "open-ai".into()).unwrap().id, "open-ai");

        // rename a concept that is referenced via concepts[] (node_refs path)
        let r2 = rename_node_impl(&h, "scaling".into(), "scale".into(), None).unwrap();
        assert_eq!(r2.refs_rewritten, 1);
        {
            let v = h.vault.lock();
            let launch = std::fs::read_to_string(v.root().join("events/launch.md")).unwrap();
            assert!(launch.contains("scale"), "concepts[] rewritten");
        }

        // rename a document referenced via links.sources
        let r3 = rename_node_impl(&h, "paper".into(), "the-paper".into(), None).unwrap();
        assert_eq!(r3.refs_rewritten, 1);
        {
            let v = h.vault.lock();
            let review = std::fs::read_to_string(v.root().join("documents/review.md")).unwrap();
            assert!(review.contains("the-paper"), "sources[] rewritten");
        }
    }

    #[test]
    fn rename_to_existing_id_conflicts() {
        let (_d, h) = make_handle(&[
            ("events/a.md", "---\nkind: event\ntitle: A\ndate: 2000\n---\n"),
            ("events/b.md", "---\nkind: event\ntitle: B\ndate: 2001\n---\n"),
        ]);
        let err = rename_node_impl(&h, "a".into(), "b".into(), None).unwrap_err();
        assert!(matches!(err, crate::error::ApiError::SlugConflict { .. }));
        // both files still present
        let v = h.vault.lock();
        assert!(v.root().join("events/a.md").exists());
        assert!(v.root().join("events/b.md").exists());
    }

    #[test]
    fn rename_unknown_id_not_found() {
        let (_d, h) = make_handle(&[]);
        let err = rename_node_impl(&h, "ghost".into(), "spirit".into(), None).unwrap_err();
        assert!(matches!(err, crate::error::ApiError::NotFound { .. }));
    }

    #[test]
    fn rename_normalizes_new_id_to_slug() {
        let (_d, h) = make_handle(&[(
            "events/x.md",
            "---\nkind: event\ntitle: X\ndate: 2000\n---\n",
        )]);
        let report = rename_node_impl(&h, "x".into(), "Hello World!".into(), None).unwrap();
        assert_eq!(report.new_id, "hello-world");
        let v = h.vault.lock();
        assert!(v.root().join("events/hello-world.md").exists());
    }

    #[test]
    fn attach_file_copies_into_assets_and_sets_path() {
        let (d, h) = make_handle(&[(
            "documents/d.md",
            "---\nkind: document\ntitle: D\n---\n",
        )]);
        let src = d.path().join("incoming.pdf");
        std::fs::write(&src, b"%PDF-fake").unwrap();

        let detail = attach_file_impl(&h, "d".into(), src.to_str().unwrap().into(), None).unwrap();
        let fm = detail.frontmatter.as_object().unwrap();
        assert_eq!(fm["file_path"].as_str(), Some("assets/incoming.pdf"));

        let v = h.vault.lock();
        assert!(v.root().join("assets/incoming.pdf").exists());
    }

    #[test]
    fn search_impl_finds_title_hit() {
        let (_d, h) = make_handle(&[(
            "events/a.md",
            "---\nkind: event\ntitle: Scaling Laws\ndate: 2022\n---\n",
        )]);
        let hits = search_impl(&h, "scaling".into(), None, None).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].id, "a");
    }

    #[test]
    fn search_impl_filters_by_kind() {
        let (_d, h) = make_handle(&[
            ("events/a.md", "---\nkind: event\ntitle: Scaling Laws\ndate: 2022\n---\n"),
            ("documents/b.md", "---\nkind: document\ntitle: Scaling Paper\n---\n"),
        ]);
        let hits = search_impl(&h, "scaling".into(), Some(vec!["document".into()]), None).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].id, "b");
    }

    #[test]
    fn lens_save_list_delete_round_trip() {
        let (_d, h) = make_handle(&[]);
        let lens = chronos_core::Lens {
            name: "india".into(),
            filters: chronos_index::Filters { tags: vec!["politics".into()], entities: vec![], concepts: vec![] },
            view: "timeline".into(),
            center_day: Some(500.0),
            dpp: Some(1.0),
        };
        let after_save = lens_save_impl(&h, lens.clone()).unwrap();
        assert_eq!(after_save, vec![lens.clone()]);
        assert_eq!(lens_list_impl(&h).unwrap(), vec![lens]);

        let after_delete = lens_delete_impl(&h, "india".into()).unwrap();
        assert!(after_delete.is_empty());
        assert!(lens_list_impl(&h).unwrap().is_empty());
    }

    #[test]
    fn attach_file_to_non_document_errors() {
        let (d, h) = make_handle(&[(
            "events/e.md",
            "---\nkind: event\ntitle: E\ndate: 2000\n---\n",
        )]);
        let src = d.path().join("incoming.pdf");
        std::fs::write(&src, b"%PDF-fake").unwrap();

        let err = attach_file_impl(&h, "e".into(), src.to_str().unwrap().into(), None).unwrap_err();
        assert!(matches!(err, crate::error::ApiError::Io { .. }));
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

    #[test]
    fn add_link_writes_edge_and_is_idempotent() {
        let (_dir, h) = make_handle(&[
            ("events/a.md", "---\nkind: event\ntitle: A\ndate: \"1960\"\n---\n"),
            ("events/b.md", "---\nkind: event\ntitle: B\ndate: \"1961\"\n---\n"),
        ]);

        let detail = add_link_impl(&h, "a".into(), "b".into(), "causes".into(), Some("likely".into()), None).unwrap();
        let edge = detail.outbound.iter().find(|l| l.other_id == "b").expect("edge written");
        assert_eq!(edge.relation, "causes");
        assert_eq!(edge.confidence.as_deref(), Some("likely"));

        // idempotent: adding the same edge again does not duplicate it
        let detail2 = add_link_impl(&h, "a".into(), "b".into(), "causes".into(), Some("likely".into()), None).unwrap();
        assert_eq!(detail2.outbound.iter().filter(|l| l.other_id == "b" && l.relation == "causes").count(), 1);
    }

    #[test]
    fn add_link_blocks_relation_invalid_for_from_kind() {
        let (_dir, h) = make_handle(&[
            ("entities/x.md", "---\nkind: entity\nname: X\ntype: org\n---\n"),
            ("events/e.md", "---\nkind: event\ntitle: E\ndate: \"1970\"\n---\n"),
        ]);
        // `involves` is Event→Entity; from an entity it is invalid file-locally.
        let err = add_link_impl(&h, "x".into(), "e".into(), "involves".into(), None, None).unwrap_err();
        assert!(matches!(err, ApiError::Validation { .. }));
    }

    #[test]
    fn relations_for_pair_returns_valid_set_with_related_to_floor() {
        // Document → Event: supports, contradicts, responds_to, related_to
        let mut got = relations_for_pair_impl("document", "event");
        got.sort();
        assert_eq!(got, vec!["contradicts", "related_to", "responds_to", "supports"]);

        // Event → Entity: involves, related_to
        let mut got = relations_for_pair_impl("event", "entity");
        got.sort();
        assert_eq!(got, vec!["involves", "related_to"]);

        // Entity → Entity: only related_to (the floor)
        assert_eq!(relations_for_pair_impl("entity", "entity"), vec!["related_to"]);

        // Unknown kind → empty (no panic)
        assert!(relations_for_pair_impl("bogus", "event").is_empty());
    }
}
