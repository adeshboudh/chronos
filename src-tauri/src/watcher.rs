//! File watcher (SD-6.1, SD-13 #4, remediation #5): catches vault edits made
//! outside Chronos (Obsidian, git pull, a text editor) while the app is open.
//! Watches the five kind directories (flat, non-recursive) and debounces
//! 250ms (D6) — on a quiet period after a burst, runs an incremental reindex
//! and emits `vault_changed`/`problems_updated` if anything actually changed.
//!
//! Chronos's own writes also fire these events, but `incremental()` diffs by
//! (mtime, size) against what's already indexed — since the app's own
//! write-through path reindexes synchronously right after writing, the
//! watcher's later pass over the same file is a no-op. No feedback loop.

use std::sync::mpsc;
use std::sync::Arc;
use std::time::Duration;

use notify::{EventKind, RecommendedWatcher, RecursiveMode, Watcher};

use crate::state::VaultHandle;

const DEBOUNCE_MS: u64 = 250;

/// Starts watching `handle`'s vault directories. The returned `Watcher` must
/// be kept alive (store it in `AppState`) — dropping it stops watching and
/// joins the debounce thread (its channel disconnects). Generic over the
/// runtime so tests can drive it with `tauri::test::MockRuntime` instead of
/// the real `Wry` app.
pub fn watch_vault<R, H>(app: H, handle: Arc<VaultHandle>) -> notify::Result<RecommendedWatcher>
where
    R: tauri::Runtime,
    H: tauri::Emitter<R> + tauri::Manager<R> + Clone + Send + 'static,
{
    let (tx, rx) = mpsc::channel::<notify::Result<notify::Event>>();
    let mut watcher = notify::recommended_watcher(tx)?;

    {
        let vault = handle.vault.lock();
        for kind in chronos_core::vault::KIND_DIRS {
            let dir = vault.root().join(kind.dir());
            if let Err(e) = watcher.watch(&dir, RecursiveMode::NonRecursive) {
                tracing::warn!(dir = %dir.display(), "watcher: failed to watch dir: {e}");
            }
        }
    }

    std::thread::spawn(move || {
        let mut pending = false;
        loop {
            match rx.recv_timeout(Duration::from_millis(DEBOUNCE_MS)) {
                Ok(Ok(event)) => {
                    // Pure reads (e.g. another app opening the file) don't change content.
                    if !matches!(event.kind, EventKind::Access(_)) {
                        pending = true;
                    }
                }
                Ok(Err(e)) => tracing::warn!("watcher: notify error: {e}"),
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    if pending {
                        pending = false;
                        flush(&app, &handle);
                    }
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            }
        }
    });

    Ok(watcher)
}

fn flush<R, H>(app: &H, handle: &VaultHandle)
where
    R: tauri::Runtime,
    H: tauri::Emitter<R> + tauri::Manager<R>,
{
    let report = {
        let vault = handle.vault.lock();
        let mut index = handle.index.lock();
        match index.incremental(&vault) {
            Ok(r) => r,
            Err(e) => {
                tracing::warn!("watcher: incremental reindex failed: {e}");
                return;
            }
        }
    };
    if report.indexed == 0 && report.removed == 0 {
        return; // nothing actually changed (e.g. our own write, already indexed)
    }
    tracing::info!(indexed = report.indexed, removed = report.removed, "watcher: external change reindexed");
    // A plain incremental() reports counts, not which ids — the frontend
    // listener invalidates its broad query keys regardless of the id list,
    // so an empty changed/removed here still drives a full refresh.
    crate::events::emit_changed_external(app, vec![], vec![]);
    crate::events::emit_problems(app, handle);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_vault_handle() -> (tempfile::TempDir, Arc<VaultHandle>) {
        let dir = tempfile::tempdir().unwrap();
        let h = VaultHandle::bootstrap(dir.path().to_path_buf()).unwrap();
        (dir, Arc::new(h))
    }

    #[test]
    fn external_file_write_is_picked_up_after_debounce() {
        let (dir, handle) = make_vault_handle();
        let app = tauri::test::mock_app();
        let app_handle = app.handle().clone();

        let _watcher = watch_vault(app_handle, handle.clone()).unwrap();

        std::fs::write(
            dir.path().join("events/external.md"),
            "---\nkind: event\ntitle: External\ndate: 2024\n---\n",
        )
        .unwrap();

        // wait past the debounce window for the watcher thread to flush
        std::thread::sleep(Duration::from_millis(DEBOUNCE_MS * 6));

        let index = handle.index.lock();
        let page = index.list_nodes(None, &chronos_core::Filters::default(), 10, 0).unwrap();
        assert_eq!(page.total, 1);
        assert_eq!(page.items[0].id, "external");
    }

    #[test]
    fn self_write_already_indexed_is_a_no_op() {
        // A file written via the normal write-through path (write + immediate
        // incremental()) is already reflected in the index by the time the
        // watcher's debounced incremental() fires — that pass must find
        // nothing changed (the no-feedback-loop guarantee this module relies on).
        let (_dir, handle) = make_vault_handle();
        {
            let vault = handle.vault.lock();
            let node = chronos_core::Node::Event(chronos_core::Event {
                id: "self-write".into(),
                title: "Self Write".into(),
                date: chronos_core::EventDate::Point(chronos_core::Edtf::parse("2024").unwrap()),
                tags: vec![],
                concepts: vec![],
                links: vec![],
                body: String::new(),
                color: None,
                extra: Default::default(),
            });
            vault.write_node(&node).unwrap();
        }
        {
            let vault = handle.vault.lock();
            let mut index = handle.index.lock();
            index.incremental(&vault).unwrap();
        }

        let vault = handle.vault.lock();
        let mut index = handle.index.lock();
        let report = index.incremental(&vault).unwrap();
        assert_eq!(report.indexed, 0);
        assert_eq!(report.removed, 0);
    }
}
