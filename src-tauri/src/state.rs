use std::path::{Path, PathBuf};
use std::sync::Arc;

use parking_lot::Mutex;

use chronos_core::vault::Vault;
use chronos_index::Index;

// ── VaultHandle ───────────────────────────────────────────────────────────────

pub struct VaultHandle {
    pub vault: Mutex<Vault>,
    pub index: Mutex<Index>,
    /// Stored separately so callers never need to lock vault just to get the path.
    pub root: PathBuf,
}

impl VaultHandle {
    pub fn bootstrap(root: PathBuf) -> Result<VaultHandle, crate::error::ApiError> {
        let vault = Vault::init(&root)?;
        let db_path = root.join(".vault").join("index.db");
        tracing::info!(db = %db_path.display(), "opening index");
        let mut index = Index::open(&db_path)?;
        let report = index.full_build(&vault)?;
        tracing::info!(
            indexed = report.indexed,
            problems = report.problem_count,
            "initial index built"
        );
        Ok(VaultHandle {
            vault: Mutex::new(vault),
            index: Mutex::new(index),
            root,
        })
    }
}

// ── AppConfig — persisted across launches ────────────────────────────────────

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, Default)]
pub struct AppConfig {
    pub last_vault: Option<PathBuf>,
}

impl AppConfig {
    pub fn load(path: &std::path::Path) -> Self {
        std::fs::read_to_string(path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, path: &std::path::Path) {
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if let Ok(json) = serde_json::to_string_pretty(self) {
            let _ = std::fs::write(path, json);
        }
    }
}

pub fn config_path() -> PathBuf {
    let cfg_home = std::env::var("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|_| {
            PathBuf::from(std::env::var("HOME").unwrap_or_else(|_| ".".into()))
                .join(".config")
        });
    cfg_home.join("chronos").join("config.json")
}

// ── VaultInfo — wire type returned to the frontend ───────────────────────────

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct VaultInfo {
    pub path: String,
    pub name: String,
}

fn info_for(root: &Path) -> VaultInfo {
    let name = root
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| root.to_string_lossy().into_owned());
    VaultInfo { path: root.to_string_lossy().into_owned(), name }
}

// ── AppState — process-wide singleton ────────────────────────────────────────

pub struct AppState {
    /// Current vault, or None if user has not opened one yet.
    /// Arc so commands can clone and release this lock before doing slow work.
    pub handle: Mutex<Option<Arc<VaultHandle>>>,
    pub config_path: PathBuf,
    /// Holds the active file watcher (Phase 3) — dropping/replacing it stops
    /// watching the previous vault. None until `arm_watcher` is called (no
    /// AppHandle is available at `AppState::new` time).
    pub watcher: Mutex<Option<notify::RecommendedWatcher>>,
}

impl AppState {
    pub fn new(config_path: PathBuf, initial: Option<VaultHandle>) -> Self {
        Self {
            handle: Mutex::new(initial.map(Arc::new)),
            config_path,
            watcher: Mutex::new(None),
        }
    }

    /// (Re)arm the file watcher on the current vault, replacing (and thereby
    /// stopping) any previous one. No-op if no vault is open.
    pub fn arm_watcher(&self, app: &tauri::AppHandle) {
        let Some(handle) = self.handle.lock().clone() else { return };
        match crate::watcher::watch_vault(app.clone(), handle) {
            Ok(w) => *self.watcher.lock() = Some(w),
            Err(e) => tracing::warn!("failed to start file watcher: {e}"),
        }
    }

    /// Clone the current handle Arc (cheap) so the outer lock is released
    /// immediately — slow commands don't block vault-switching.
    pub fn current_vault(&self) -> Result<Arc<VaultHandle>, crate::error::ApiError> {
        self.handle
            .lock()
            .clone()
            .ok_or(crate::error::ApiError::NoVault)
    }

    pub fn vault_info(&self) -> Option<VaultInfo> {
        self.handle
            .lock()
            .as_ref()
            .map(|h| info_for(&h.root))
    }

    /// Open an existing folder as a vault (Vault::init is idempotent — safe to
    /// call on a pre-existing vault). `path` is JS-supplied (SD-10): reject
    /// anything that doesn't already exist as a directory, rather than
    /// silently `mkdir -p`-ing an arbitrary filesystem location. Canonicalize
    /// so the stored root is consistent regardless of how the path was
    /// spelled (symlinks, `..`, relative components) — every later vault file
    /// op joins from this root, so a canonical root is what keeps them
    /// resolved under it.
    pub fn open_vault(&self, path: PathBuf) -> Result<VaultInfo, crate::error::ApiError> {
        let path = path.canonicalize().map_err(|_| crate::error::ApiError::Io {
            message: format!("'{}' does not exist", path.display()),
        })?;
        if !path.is_dir() {
            return Err(crate::error::ApiError::Io {
                message: format!("'{}' is not a directory", path.display()),
            });
        }
        tracing::info!(path = %path.display(), "open_vault");
        // Bootstrap outside the lock so slow indexing doesn't block other commands.
        let handle = VaultHandle::bootstrap(path.clone())?;
        let info = info_for(&path);
        *self.handle.lock() = Some(Arc::new(handle));
        self.persist_config(Some(&path));
        tracing::info!(name = %info.name, "vault opened");
        Ok(info)
    }

    fn persist_config(&self, vault_path: Option<&PathBuf>) {
        let cfg = AppConfig { last_vault: vault_path.cloned() };
        cfg.save(&self.config_path);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn state() -> (tempfile::TempDir, AppState) {
        let dir = tempfile::tempdir().unwrap();
        (dir, AppState::new(PathBuf::from("/tmp/chronos-test-config.json"), None))
    }

    #[test]
    fn open_vault_rejects_nonexistent_path() {
        let (dir, app) = state();
        let err = app.open_vault(dir.path().join("ghost")).unwrap_err();
        assert!(matches!(err, crate::error::ApiError::Io { .. }));
    }

    #[test]
    fn open_vault_rejects_a_file_path() {
        let (dir, app) = state();
        let file = dir.path().join("not-a-dir.txt");
        std::fs::write(&file, b"hello").unwrap();
        let err = app.open_vault(file).unwrap_err();
        assert!(matches!(err, crate::error::ApiError::Io { .. }));
    }

    #[test]
    fn open_vault_accepts_existing_dir() {
        let (dir, app) = state();
        let info = app.open_vault(dir.path().to_path_buf()).unwrap();
        assert_eq!(info.path, dir.path().canonicalize().unwrap().to_string_lossy());
    }
}
