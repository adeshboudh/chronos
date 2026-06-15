use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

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
}

impl AppState {
    pub fn new(config_path: PathBuf, initial: Option<VaultHandle>) -> Self {
        Self {
            handle: Mutex::new(initial.map(Arc::new)),
            config_path,
        }
    }

    /// Clone the current handle Arc (cheap) so the outer lock is released
    /// immediately — slow commands don't block vault-switching.
    pub fn current_vault(&self) -> Result<Arc<VaultHandle>, crate::error::ApiError> {
        self.handle
            .lock()
            .unwrap()
            .clone()
            .ok_or(crate::error::ApiError::NoVault)
    }

    pub fn vault_info(&self) -> Option<VaultInfo> {
        self.handle
            .lock()
            .unwrap()
            .as_ref()
            .map(|h| info_for(&h.root))
    }

    /// Open an existing folder as a vault (Vault::init is idempotent — safe to
    /// call on a pre-existing vault).
    pub fn open_vault(&self, path: PathBuf) -> Result<VaultInfo, crate::error::ApiError> {
        tracing::info!(path = %path.display(), "open_vault");
        // Bootstrap outside the lock so slow indexing doesn't block other commands.
        let handle = VaultHandle::bootstrap(path.clone())?;
        let info = info_for(&path);
        *self.handle.lock().unwrap() = Some(Arc::new(handle));
        self.persist_config(Some(&path));
        tracing::info!(name = %info.name, "vault opened");
        Ok(info)
    }

    fn persist_config(&self, vault_path: Option<&PathBuf>) {
        let cfg = AppConfig { last_vault: vault_path.cloned() };
        cfg.save(&self.config_path);
    }
}
