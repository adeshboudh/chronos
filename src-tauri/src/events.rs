use tauri_specta::Event as _;

#[derive(Clone, Debug, serde::Serialize, serde::Deserialize, specta::Type, tauri_specta::Event)]
pub struct VaultChanged {
    pub changed: Vec<String>,
    pub removed: Vec<String>,
    pub source: String,
}

#[derive(Clone, Debug, serde::Serialize, serde::Deserialize, specta::Type, tauri_specta::Event)]
pub struct ProblemsUpdated {
    pub error_count: u32,
    pub warning_count: u32,
}

// Generic over the runtime (not just `tauri::AppHandle` = `AppHandle<Wry>`)
// so `watcher.rs` can drive these against `tauri::test::MockRuntime` in tests.
pub fn emit_changed<R: tauri::Runtime, H: tauri::Emitter<R> + tauri::Manager<R>>(
    app: &H,
    changed: Vec<String>,
    removed: Vec<String>,
) {
    let _ = VaultChanged { changed, removed, source: "app".into() }.emit(app);
}

/// Same payload shape, `source: "external"` — a file changed on disk outside
/// any Chronos command (the file watcher, SD-13 #4). The frontend listener
/// doesn't branch on `source`; it exists so a future UI ("vault changed on
/// disk" toast) can distinguish the two without a payload change.
pub fn emit_changed_external<R: tauri::Runtime, H: tauri::Emitter<R> + tauri::Manager<R>>(
    app: &H,
    changed: Vec<String>,
    removed: Vec<String>,
) {
    let _ = VaultChanged { changed, removed, source: "external".into() }.emit(app);
}

pub fn emit_problems<R: tauri::Runtime, H: tauri::Emitter<R> + tauri::Manager<R>>(
    app: &H,
    h: &crate::state::VaultHandle,
) {
    let problems = h.index.lock().list_problems().unwrap_or_default();
    let errors = problems
        .iter()
        .filter(|p| p.severity == chronos_core::Severity::Error)
        .count() as u32;
    let warnings = (problems.len() as u32).saturating_sub(errors);
    let _ = ProblemsUpdated { error_count: errors, warning_count: warnings }.emit(app);
}
