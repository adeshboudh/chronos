//! The only module that touches the filesystem (SD file-structure rule).

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};

use crate::model::Kind;

pub const KIND_DIRS: [Kind; 5] = [
    Kind::Event,
    Kind::Document,
    Kind::Entity,
    Kind::Concept,
    Kind::Claim,
];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultConfig {
    pub schema_version: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ScanEntry {
    pub id: String,
    pub kind_dir: Kind,
    /// Absolute path on disk.
    pub path: PathBuf,
    /// Vault-relative path, e.g. "events/chatgpt-launch.md".
    pub rel_path: String,
    /// Unix seconds.
    pub mtime: i64,
}

#[derive(Debug)]
pub struct Vault {
    root: PathBuf,
}

impl Vault {
    /// Open an existing vault; errors if `.vault/` is missing.
    pub fn open(root: impl AsRef<Path>) -> io::Result<Vault> {
        let root = root.as_ref().to_path_buf();
        if !root.join(".vault").is_dir() {
            return Err(io::Error::new(
                io::ErrorKind::NotFound,
                format!("{} is not a Chronos vault (.vault/ missing)", root.display()),
            ));
        }
        Ok(Vault { root })
    }

    /// Create the §8.2 layout (idempotent) and a v1 config if absent.
    pub fn init(root: impl AsRef<Path>) -> io::Result<Vault> {
        let root = root.as_ref().to_path_buf();
        for kind in KIND_DIRS {
            fs::create_dir_all(root.join(kind.dir()))?;
        }
        fs::create_dir_all(root.join("assets"))?;
        fs::create_dir_all(root.join(".vault"))?;
        let cfg_path = root.join(".vault/config.yaml");
        if !cfg_path.exists() {
            let cfg = VaultConfig { schema_version: 1, name: None };
            let yaml = serde_yaml_ng::to_string(&cfg)
                .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))?;
            fs::write(&cfg_path, yaml)?;
        }
        Ok(Vault { root })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn config(&self) -> io::Result<VaultConfig> {
        let raw = fs::read_to_string(self.root.join(".vault/config.yaml"))?;
        serde_yaml_ng::from_str(&raw).map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))
    }

    /// Walk exactly the five kind directories for `*.md` (SD-5.5).
    pub fn scan(&self) -> io::Result<Vec<ScanEntry>> {
        let mut out = Vec::new();
        for kind in KIND_DIRS {
            let dir = self.root.join(kind.dir());
            let read = match fs::read_dir(&dir) {
                Ok(r) => r,
                Err(e) if e.kind() == io::ErrorKind::NotFound => continue,
                Err(e) => return Err(e),
            };
            for entry in read {
                let entry = entry?;
                let path = entry.path();
                let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
                    continue;
                };
                if name.starts_with('.') || !name.ends_with(".md") || !path.is_file() {
                    continue;
                }
                let id = name.trim_end_matches(".md").to_string();
                let mtime = entry
                    .metadata()?
                    .modified()?
                    .duration_since(UNIX_EPOCH)
                    .map(|d| d.as_secs() as i64)
                    .unwrap_or(0);
                out.push(ScanEntry {
                    rel_path: format!("{}/{}", kind.dir(), name),
                    id,
                    kind_dir: kind,
                    path,
                    mtime,
                });
            }
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn init_creates_layout_and_config() {
        let dir = tempfile::tempdir().unwrap();
        let vault = Vault::init(dir.path()).unwrap();
        for d in ["events", "documents", "entities", "concepts", "claims", "assets", ".vault"] {
            assert!(dir.path().join(d).is_dir(), "missing {d}");
        }
        let cfg = vault.config().unwrap();
        assert_eq!(cfg.schema_version, 1);
    }

    #[test]
    fn open_requires_vault_marker() {
        let dir = tempfile::tempdir().unwrap();
        assert!(Vault::open(dir.path()).is_err(), "no .vault/ => not a vault");
        Vault::init(dir.path()).unwrap();
        assert!(Vault::open(dir.path()).is_ok());
    }

    #[test]
    fn scan_finds_md_files_with_kind_and_id() {
        let dir = tempfile::tempdir().unwrap();
        let vault = Vault::init(dir.path()).unwrap();
        std::fs::write(dir.path().join("events/chatgpt-launch.md"), "x").unwrap();
        std::fs::write(dir.path().join("entities/openai.md"), "x").unwrap();
        std::fs::write(dir.path().join("events/notes.txt"), "x").unwrap();
        std::fs::write(dir.path().join("events/.hidden.md"), "x").unwrap();
        std::fs::write(dir.path().join("assets/paper.pdf"), "x").unwrap();

        let mut entries = vault.scan().unwrap();
        entries.sort_by(|a, b| a.id.cmp(&b.id));
        let ids: Vec<(&str, Kind)> = entries.iter().map(|e| (e.id.as_str(), e.kind_dir)).collect();
        assert_eq!(ids, vec![("chatgpt-launch", Kind::Event), ("openai", Kind::Entity)]);
        assert_eq!(entries[0].rel_path, "events/chatgpt-launch.md");
        assert!(entries[0].mtime > 0);
    }

    #[test]
    fn scan_tolerates_missing_kind_dir() {
        let dir = tempfile::tempdir().unwrap();
        let vault = Vault::init(dir.path()).unwrap();
        std::fs::remove_dir(dir.path().join("claims")).unwrap();
        assert!(vault.scan().unwrap().iter().all(|e| e.kind_dir != Kind::Claim));
    }
}
