//! The only module that touches the filesystem (SD file-structure rule).

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};

use crate::frontmatter::{ParseOutcome, parse_node, serialize_node};
use crate::lens::Lens;
use crate::model::{Kind, Node};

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
    /// Unix milliseconds (finer than seconds so two writes in the same second
    /// still register as changed during incremental reindex).
    pub mtime: i64,
    /// File size in bytes — second half of the change-detection key, catches
    /// edits the millisecond mtime might miss.
    pub size: i64,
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
                format!(
                    "{} is not a Chronos vault (.vault/ missing)",
                    root.display()
                ),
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
            let cfg = VaultConfig {
                schema_version: 1,
                name: None,
            };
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

    pub fn write_config(&self, cfg: &VaultConfig) -> io::Result<()> {
        let yaml = serde_yaml_ng::to_string(cfg)
            .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))?;
        fs::write(self.root.join(".vault/config.yaml"), yaml)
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
                let meta = entry.metadata()?;
                let mtime = meta
                    .modified()?
                    .duration_since(UNIX_EPOCH)
                    .map(|d| d.as_millis() as i64)
                    .unwrap_or(0);
                let size = meta.len() as i64;
                out.push(ScanEntry {
                    rel_path: format!("{}/{}", kind.dir(), name),
                    id,
                    kind_dir: kind,
                    path,
                    mtime,
                    size,
                });
            }
        }
        Ok(out)
    }

    pub fn read_node(&self, entry: &ScanEntry) -> io::Result<ParseOutcome> {
        let content = fs::read_to_string(&entry.path)?;
        Ok(parse_node(&entry.id, &entry.rel_path, &content))
    }

    /// Atomic write (SD-5.5): temp file in the same directory, then rename.
    pub fn write_node(&self, node: &Node) -> io::Result<PathBuf> {
        use std::io::Write;
        let dir = self.root.join(node.kind().dir());
        fs::create_dir_all(&dir)?;
        let target = dir.join(format!("{}.md", node.id()));
        tracing::debug!(id = node.id(), kind = node.kind().as_str(), path = %target.display(), "write_node");
        let mut tmp = tempfile::NamedTempFile::new_in(&dir)?;
        tmp.write_all(serialize_node(node).as_bytes())?;
        tmp.flush()?;
        tmp.persist(&target).map_err(|e| e.error)?;
        Ok(target)
    }

    pub fn delete_node(&self, kind: Kind, id: &str) -> io::Result<()> {
        tracing::debug!(id, kind = kind.as_str(), "delete_node");
        fs::remove_file(self.root.join(kind.dir()).join(format!("{id}.md")))
    }

    /// Copy a foreign file into assets/ (§5.2); returns the vault-relative path.
    pub fn attach_asset(&self, src: &Path) -> io::Result<String> {
        let name = src
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "source has no filename"))?;
        let assets = self.root.join("assets");
        fs::create_dir_all(&assets)?;

        let (stem, ext) = match name.rsplit_once('.') {
            Some((s, e)) if !s.is_empty() => (s.to_string(), format!(".{e}")),
            _ => (name.to_string(), String::new()),
        };
        let mut candidate = name.to_string();
        let mut n = 2u32;
        while assets.join(&candidate).exists() {
            candidate = format!("{stem}-{n}{ext}");
            n += 1;
        }
        fs::copy(src, assets.join(&candidate))?;
        tracing::debug!(src = %src.display(), dest = %candidate, "attach_asset");
        Ok(format!("assets/{candidate}"))
    }

    /// Saved lenses (SD-8.6, D15): user data, never in `index.db`. Missing
    /// file ⇒ empty list, not an error (a fresh vault has none yet).
    pub fn list_lenses(&self) -> io::Result<Vec<Lens>> {
        let path = self.root.join(".vault/lenses.yaml");
        if !path.exists() {
            return Ok(vec![]);
        }
        let raw = fs::read_to_string(path)?;
        serde_yaml_ng::from_str(&raw).map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))
    }

    fn write_lenses(&self, lenses: &[Lens]) -> io::Result<()> {
        use std::io::Write;
        let dir = self.root.join(".vault");
        fs::create_dir_all(&dir)?;
        let yaml = serde_yaml_ng::to_string(lenses)
            .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))?;
        let mut tmp = tempfile::NamedTempFile::new_in(&dir)?;
        tmp.write_all(yaml.as_bytes())?;
        tmp.flush()?;
        tmp.persist(dir.join("lenses.yaml")).map_err(|e| e.error)?;
        Ok(())
    }

    /// Upsert by name; returns the full list after the change.
    pub fn save_lens(&self, lens: Lens) -> io::Result<Vec<Lens>> {
        let mut lenses = self.list_lenses()?;
        match lenses.iter_mut().find(|l| l.name == lens.name) {
            Some(existing) => *existing = lens,
            None => lenses.push(lens),
        }
        self.write_lenses(&lenses)?;
        Ok(lenses)
    }

    /// Delete by name; returns the full list after the change. No-op (not an
    /// error) if the name doesn't exist.
    pub fn delete_lens(&self, name: &str) -> io::Result<Vec<Lens>> {
        let mut lenses = self.list_lenses()?;
        lenses.retain(|l| l.name != name);
        self.write_lenses(&lenses)?;
        Ok(lenses)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn init_creates_layout_and_config() {
        let dir = tempfile::tempdir().unwrap();
        let vault = Vault::init(dir.path()).unwrap();
        for d in [
            "events",
            "documents",
            "entities",
            "concepts",
            "claims",
            "assets",
            ".vault",
        ] {
            assert!(dir.path().join(d).is_dir(), "missing {d}");
        }
        let cfg = vault.config().unwrap();
        assert_eq!(cfg.schema_version, 1);
    }

    #[test]
    fn open_requires_vault_marker() {
        let dir = tempfile::tempdir().unwrap();
        assert!(
            Vault::open(dir.path()).is_err(),
            "no .vault/ => not a vault"
        );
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
        let ids: Vec<(&str, Kind)> = entries
            .iter()
            .map(|e| (e.id.as_str(), e.kind_dir))
            .collect();
        assert_eq!(
            ids,
            vec![("chatgpt-launch", Kind::Event), ("openai", Kind::Entity)]
        );
        assert_eq!(entries[0].rel_path, "events/chatgpt-launch.md");
        assert!(entries[0].mtime > 0);
    }

    #[test]
    fn scan_tolerates_missing_kind_dir() {
        let dir = tempfile::tempdir().unwrap();
        let vault = Vault::init(dir.path()).unwrap();
        std::fs::remove_dir(dir.path().join("claims")).unwrap();
        assert!(
            vault
                .scan()
                .unwrap()
                .iter()
                .all(|e| e.kind_dir != Kind::Claim)
        );
    }

    fn sample_vault() -> (tempfile::TempDir, Vault) {
        let dir = tempfile::tempdir().unwrap();
        let vault = Vault::init(dir.path()).unwrap();
        (dir, vault)
    }

    #[test]
    fn read_node_parses_and_flags() {
        let (dir, vault) = sample_vault();
        std::fs::write(
            dir.path().join("events/ok.md"),
            "---\nkind: event\ntitle: OK\ndate: 1962\n---\nbody\n",
        )
        .unwrap();
        std::fs::write(dir.path().join("events/broken.md"), "no frontmatter").unwrap();

        let entries = vault.scan().unwrap();
        let ok = entries.iter().find(|e| e.id == "ok").unwrap();
        let broken = entries.iter().find(|e| e.id == "broken").unwrap();

        let out = vault.read_node(ok).unwrap();
        assert!(out.node.is_some() && out.problems.is_empty());

        let out = vault.read_node(broken).unwrap();
        assert!(out.node.is_none());
        assert_eq!(out.problems.len(), 1);
        assert_eq!(out.problems[0].file_path, "events/broken.md");
    }

    #[test]
    fn write_node_is_atomic_and_round_trips() {
        let (dir, vault) = sample_vault();
        let content = "---\nkind: concept\nname: Scaling\ntags: [ai]\n---\nBody.\n";
        let node = crate::frontmatter::parse_node("scaling", "concepts/scaling.md", content)
            .node
            .unwrap();

        let path = vault.write_node(&node).unwrap();
        assert_eq!(path, dir.path().join("concepts/scaling.md"));

        let leftovers: Vec<_> = std::fs::read_dir(dir.path().join("concepts"))
            .unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| e.file_name() != "scaling.md")
            .collect();
        assert!(leftovers.is_empty(), "{leftovers:?}");

        let entries = vault.scan().unwrap();
        let entry = entries.iter().find(|e| e.id == "scaling").unwrap();
        let reread = vault.read_node(entry).unwrap().node.unwrap();
        assert_eq!(node, reread);
    }

    #[test]
    fn delete_node_removes_file() {
        let (dir, vault) = sample_vault();
        std::fs::write(
            dir.path().join("concepts/x.md"),
            "---\nkind: concept\nname: X\n---\n",
        )
        .unwrap();
        vault.delete_node(Kind::Concept, "x").unwrap();
        assert!(!dir.path().join("concepts/x.md").exists());
        assert!(
            vault.delete_node(Kind::Concept, "x").is_err(),
            "double delete errors"
        );
    }

    #[test]
    fn attach_asset_copies_with_collision_suffix() {
        let (dir, vault) = sample_vault();
        let src_dir = tempfile::tempdir().unwrap();
        let src = src_dir.path().join("paper.pdf");
        std::fs::write(&src, b"pdf bytes").unwrap();

        assert_eq!(vault.attach_asset(&src).unwrap(), "assets/paper.pdf");
        assert_eq!(vault.attach_asset(&src).unwrap(), "assets/paper-2.pdf");
        assert_eq!(vault.attach_asset(&src).unwrap(), "assets/paper-3.pdf");
        assert!(dir.path().join("assets/paper-2.pdf").exists());
    }

    fn sample_lens(name: &str) -> Lens {
        Lens {
            name: name.into(),
            filters: crate::filters::Filters { tags: vec!["ai".into()], entities: vec![], concepts: vec![] },
            view: "timeline".into(),
            center_day: Some(1000.0),
            dpp: Some(0.5),
        }
    }

    #[test]
    fn list_lenses_missing_file_is_empty_not_error() {
        let (_dir, vault) = sample_vault();
        assert_eq!(vault.list_lenses().unwrap(), vec![]);
    }

    #[test]
    fn save_lens_round_trips_and_upserts_by_name() {
        let (_dir, vault) = sample_vault();
        vault.save_lens(sample_lens("india")).unwrap();
        let after = vault.save_lens(sample_lens("us")).unwrap();
        assert_eq!(after.len(), 2);

        let mut updated = sample_lens("india");
        updated.view = "graph".into();
        let after = vault.save_lens(updated).unwrap();
        assert_eq!(after.len(), 2); // upsert, not append
        let india = after.iter().find(|l| l.name == "india").unwrap();
        assert_eq!(india.view, "graph");

        let reloaded = vault.list_lenses().unwrap();
        assert_eq!(reloaded.len(), 2);
    }

    #[test]
    fn delete_lens_removes_by_name() {
        let (_dir, vault) = sample_vault();
        vault.save_lens(sample_lens("india")).unwrap();
        vault.save_lens(sample_lens("us")).unwrap();

        let after = vault.delete_lens("india").unwrap();
        assert_eq!(after.len(), 1);
        assert_eq!(after[0].name, "us");

        // deleting an unknown name is a no-op, not an error
        let after = vault.delete_lens("ghost").unwrap();
        assert_eq!(after.len(), 1);
    }
}
