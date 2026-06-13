use std::path::PathBuf;
use std::sync::Mutex;

use chronos_core::vault::Vault;
use chronos_index::Index;

/// Process-wide handle. The Vault Mutex is the SD-5.5 write mutex.
pub struct VaultHandle {
    pub vault: Mutex<Vault>,
    pub index: Mutex<Index>,
}

impl VaultHandle {
    /// Open (or first-run init) vault at `root`, open index db at `.vault/index.db`,
    /// run full build so fresh db matches disk.
    pub fn bootstrap(root: PathBuf) -> Result<VaultHandle, crate::error::ApiError> {
        let vault = Vault::init(&root)?;
        let db_path = root.join(".vault").join("index.db");
        let mut index = Index::open(&db_path)?;
        index.full_build(&vault)?;
        Ok(VaultHandle {
            vault: Mutex::new(vault),
            index: Mutex::new(index),
        })
    }
}
