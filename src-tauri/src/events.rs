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

pub fn emit_changed(app: &tauri::AppHandle, changed: Vec<String>, removed: Vec<String>) {
    let _ = VaultChanged { changed, removed, source: "app".into() }.emit(app);
}

pub fn emit_problems(app: &tauri::AppHandle, h: &crate::state::VaultHandle) {
    let problems = h.index.lock().unwrap().list_problems().unwrap_or_default();
    let errors = problems
        .iter()
        .filter(|p| p.severity == chronos_core::Severity::Error)
        .count() as u32;
    let warnings = (problems.len() as u32).saturating_sub(errors);
    let _ = ProblemsUpdated { error_count: errors, warning_count: warnings }.emit(app);
}
