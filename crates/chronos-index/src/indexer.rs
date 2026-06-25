//! Full build, mtime-incremental, single-file rows (SD-6.1).
//! Only this module writes data rows; queries.rs is read-only.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::time::UNIX_EPOCH;

use chronos_core::frontmatter::parse_node;
use chronos_core::model::{EventDate, Kind, Node, Relation};
use chronos_core::problem::{Problem, ProblemCode};
use chronos_core::vault::{ScanEntry, Vault};
use rusqlite::{Connection, params};

/// One vault file ready for indexing.
pub struct FileRecord<'a> {
    pub id: &'a str,
    /// Vault-relative, e.g. "events/x.md".
    pub rel_path: &'a str,
    pub mtime: i64,
    pub size: i64,
    pub content: &'a str,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, serde::Serialize, specta::Type)]
pub struct IndexReport {
    pub indexed: usize,
    pub removed: usize,
    pub problem_count: usize,
}

pub(crate) fn insert_problem(conn: &Connection, p: &Problem) -> Result<(), rusqlite::Error> {
    conn.execute(
        "INSERT INTO problems(node_id, file_path, code, severity, message)
         VALUES(?1, ?2, ?3, ?4, ?5)",
        params![
            p.node_id,
            p.file_path,
            p.code.as_str(),
            p.severity.as_str(),
            p.message
        ],
    )?;
    Ok(())
}

/// Remove every row belonging to a file: node, links it owns, refs, FTS,
/// and its file-attached problems.
pub(crate) fn delete_file_rows(
    conn: &Connection,
    id: &str,
    rel_path: &str,
) -> Result<(), rusqlite::Error> {
    conn.execute("DELETE FROM nodes WHERE id = ?1", [id])?;
    conn.execute("DELETE FROM links WHERE from_id = ?1", [id])?;
    conn.execute("DELETE FROM node_refs WHERE node_id = ?1", [id])?;
    conn.execute("DELETE FROM node_fts WHERE id = ?1", [id])?;
    conn.execute("DELETE FROM problems WHERE file_path = ?1", [rel_path])?;
    Ok(())
}

/// Parse one file and write all its rows. Returns true when a nodes row was
/// produced (parse succeeded), false for problems-only files — build reports
/// count node-producing files. E_RELATION_KIND parse problems are filtered:
/// the cross-file pass (revalidate_cross) re-derives them from the tables,
/// from-side and to-side both (plan decision 1).
pub(crate) fn write_file_rows(
    conn: &Connection,
    rec: &FileRecord,
) -> Result<bool, rusqlite::Error> {
    delete_file_rows(conn, rec.id, rec.rel_path)?;
    insert_file_rows(conn, rec)
}

/// Insert-only variant: assumes no existing rows for this id (the caller wiped
/// the tables). `full_build` uses this — the per-file `delete_file_rows` it
/// otherwise does is pure waste after the up-front `DELETE FROM ...`, and the
/// FTS5 delete-by-id scans the whole index each call, making the build O(n²).
pub(crate) fn insert_file_rows(
    conn: &Connection,
    rec: &FileRecord,
) -> Result<bool, rusqlite::Error> {
    let outcome = parse_node(rec.id, rec.rel_path, rec.content);
    for p in outcome
        .problems
        .iter()
        .filter(|p| p.code != ProblemCode::RelationKind)
    {
        insert_problem(conn, p)?;
    }
    let Some(node) = &outcome.node else {
        // worst case (SD-5.4): id + raw content searchable, nothing else
        conn.execute(
            "INSERT INTO node_fts(id, title, body, tags, aliases)
             VALUES(?1, '', ?2, '', '')",
            params![rec.id, rec.content],
        )?;
        return Ok(false);
    };

    let (date_raw, sort_key, sort_key_end, ongoing, precision, circa) = date_columns(node);
    let tags_json = serde_json::to_string(node.tags()).expect("strings always serialize");
    let meta = meta_json(node).to_string();
    conn.execute(
        "INSERT INTO nodes(id, kind, title, date_raw, sort_key, sort_key_end,
                           ongoing, precision, circa, tags, meta, file_path, mtime, size)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
        params![
            node.id(),
            node.kind().as_str(),
            node.title(),
            date_raw,
            sort_key,
            sort_key_end,
            ongoing as i64,
            precision,
            circa as i64,
            tags_json,
            meta,
            rec.rel_path,
            rec.mtime,
            rec.size,
        ],
    )?;

    for link in node.links() {
        conn.execute(
            "INSERT INTO links(from_id, to_id, relation, role, confidence, note, sources)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                node.id(),
                link.to,
                link.relation.as_str(),
                link.role,
                link.confidence.map(|c| c.as_str()),
                link.note,
                serde_json::to_string(&link.sources).expect("strings always serialize"),
            ],
        )?;
    }

    if let Node::Event(e) = node {
        for r in &e.concepts {
            conn.execute(
                "INSERT OR IGNORE INTO node_refs(node_id, ref_id, ref_field)
                 VALUES(?1, ?2, 'concepts')",
                params![node.id(), r],
            )?;
        }
    }

    let aliases = match node {
        Node::Entity(en) => en.aliases.join(" "),
        _ => String::new(),
    };
    conn.execute(
        "INSERT INTO node_fts(id, title, body, tags, aliases)
         VALUES(?1, ?2, ?3, ?4, ?5)",
        params![
            node.id(),
            node.title(),
            node.body(),
            node.tags().join(" "),
            aliases
        ],
    )?;
    Ok(true)
}

/// (date_raw, sort_key, sort_key_end, ongoing, precision, circa) per SD-6.2
/// and plan decision 4.
#[allow(clippy::type_complexity)]
fn date_columns(
    node: &Node,
) -> (
    Option<String>,
    Option<i64>,
    Option<i64>,
    bool,
    Option<&'static str>,
    bool,
) {
    if let Node::Concept(c) = node {
        return match &c.date {
            None => (None, None, None, false, None, false),
            Some(d) => {
                let circa = d.circa() || c.end_date.as_ref().is_some_and(|e| e.circa());
                match &c.end_date {
                    // bounded era: date → end_date
                    Some(e) => (
                        Some(format!("{}/{}", d.raw(), e.raw())),
                        Some(d.span_start()),
                        Some(e.span_end()),
                        false,
                        Some(d.precision().as_str()),
                        circa,
                    ),
                    // open era: date → present
                    None => (
                        Some(d.raw().to_string()),
                        Some(d.span_start()),
                        Some(d.span_end()),
                        true,
                        Some(d.precision().as_str()),
                        circa,
                    ),
                }
            }
        };
    }
    if let Node::Claim(c) = node {
        return match &c.date {
            Some(d) => (Some(d.raw().to_string()), Some(d.span_start()), Some(d.span_end()), false, Some(d.precision().as_str()), d.circa()),
            None => (None, None, None, false, None, false),
        };
    }
    // Documents use published_date as their timeline anchor.
    if let Node::Document(d) = node {
        return match &d.published_date {
            Some(pub_date) => (
                Some(pub_date.raw().to_string()),
                Some(pub_date.span_start()),
                Some(pub_date.span_end()),
                false,
                Some(pub_date.precision().as_str()),
                pub_date.circa(),
            ),
            None => (None, None, None, false, None, false),
        };
    }
    let Node::Event(e) = node else {
        return (None, None, None, false, None, false);
    };
    match &e.date {
        EventDate::Point(d) => (
            Some(d.raw().to_string()),
            Some(d.span_start()),
            Some(d.span_end()),
            false,
            Some(d.precision().as_str()),
            d.circa(),
        ),
        EventDate::Range { start, end } => {
            let raw = match end {
                Some(e2) => format!("{}/{}", start.raw(), e2.raw()),
                None => format!("{}/..", start.raw()),
            };
            let (end_key, ongoing) = match end {
                Some(e2) => (e2.span_end(), false),
                None => (start.span_end(), true),
            };
            let circa = start.circa() || end.as_ref().is_some_and(|e2| e2.circa());
            (
                Some(raw),
                Some(start.span_start()),
                Some(end_key),
                ongoing,
                Some(start.precision().as_str()),
                circa,
            )
        }
    }
}

/// Kind-specific JSON for the nodes.meta column (SD-6.2).
fn meta_json(node: &Node) -> serde_json::Value {
    let mut v = match node {
        Node::Event(_) => serde_json::json!({}),
        Node::Concept(c) => serde_json::json!({
            "date": c.date.as_ref().map(|d| d.raw()),
            "end_date": c.end_date.as_ref().map(|d| d.raw()),
        }),
        Node::Document(d) => serde_json::json!({
            "url": d.url,
            "archived_url": d.archived_url,
            "file_path": d.file_path,
            "source": d.source,
            "published_raw": d.published_date.as_ref().map(|e| e.raw()),
            "published_sort_key": d.published_date.as_ref().map(|e| e.span_start()),
        }),
        Node::Entity(en) => serde_json::json!({
            "type": en.entity_type.as_str(),
            "aliases": en.aliases,
            "birth_date_raw": en.birth_date.as_ref().map(|e| e.raw()),
            "birth_sort_key": en.birth_date.as_ref().map(|e| e.span_start()),
            "death_date_raw": en.death_date.as_ref().map(|e| e.raw()),
            "death_sort_key": en.death_date.as_ref().map(|e| e.span_start()),
            // Filled in by `recompute_entity_roles` after all files are indexed —
            // role periods are derived from `involves` links on event nodes, not
            // authored on the entity itself (single source of truth, no drift).
            "roles": Vec::<serde_json::Value>::new(),
        }),
        Node::Claim(c) => serde_json::json!({ "status": c.status.as_str() }),
    };
    if let Some(obj) = v.as_object_mut() {
        obj.insert("color".to_string(), serde_json::json!(node.color()));
    }
    v
}

/// Derive each entity's role periods from incoming `involves` links (with a
/// `role` set) on event nodes, and patch them into `nodes.meta`. Events are the
/// single source of truth for role tenure — entities no longer author `roles:`
/// in frontmatter, so there is exactly one place a role period's dates live.
pub(crate) fn recompute_entity_roles(conn: &Connection) -> Result<(), rusqlite::Error> {
    let mut by_entity: HashMap<String, Vec<serde_json::Value>> = HashMap::new();
    {
        let mut stmt = conn.prepare(
            "SELECT l.to_id, l.role, n.sort_key, n.sort_key_end, n.ongoing
             FROM links l
             JOIN nodes n ON n.id = l.from_id
             JOIN nodes en ON en.id = l.to_id
             WHERE l.relation = 'involves' AND l.role IS NOT NULL AND en.kind = 'entity'",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, Option<i64>>(2)?,
                r.get::<_, Option<i64>>(3)?,
                r.get::<_, i64>(4)?,
            ))
        })?;
        for row in rows {
            let (to_id, role, start_key, end_key, ongoing) = row?;
            by_entity.entry(to_id).or_default().push(serde_json::json!({
                "role": role,
                "start_sort_key": start_key,
                "end_sort_key": end_key,
                "ongoing": ongoing != 0,
            }));
        }
    }
    for (entity_id, mut roles) in by_entity {
        roles.sort_by_key(|r| r.get("start_sort_key").and_then(|v| v.as_i64()).unwrap_or(i64::MAX));
        let meta_text: String = conn.query_row(
            "SELECT meta FROM nodes WHERE id = ?1",
            [&entity_id],
            |r| r.get(0),
        )?;
        let mut meta: serde_json::Value =
            serde_json::from_str(&meta_text).unwrap_or_else(|_| serde_json::json!({}));
        if let Some(obj) = meta.as_object_mut() {
            obj.insert("roles".to_string(), serde_json::Value::Array(roles));
        }
        conn.execute(
            "UPDATE nodes SET meta = ?1 WHERE id = ?2",
            params![meta.to_string(), entity_id],
        )?;
    }
    Ok(())
}

fn duplicate_ids(entries: &[ScanEntry]) -> HashSet<String> {
    let mut counts: HashMap<&str, u32> = HashMap::new();
    for e in entries {
        *counts.entry(e.id.as_str()).or_default() += 1;
    }
    counts
        .into_iter()
        .filter(|&(_, c)| c > 1)
        .map(|(s, _)| s.to_string())
        .collect()
}

fn slug_dup_problem(entry: &ScanEntry) -> Problem {
    Problem::new(
        ProblemCode::SlugDup,
        entry.rel_path.as_str(),
        Some(&entry.id),
        format!(
            "id '{}' is used by more than one file (IDs are vault-global, §8.5)",
            entry.id
        ),
    )
}

impl crate::schema::Index {
    /// Walk the vault, wipe data rows, reindex everything in one transaction
    /// (SD-6.1). Budget: < 5 s at 10k nodes (§12) — criterion bench lands M1
    /// with the synthetic vault.
    pub fn full_build(&mut self, vault: &Vault) -> Result<IndexReport, crate::schema::IndexError> {
        let entries = vault.scan()?;
        tracing::info!(files = entries.len(), "full_build start");
        let vault_schema = vault.config()?.schema_version;
        let dups = duplicate_ids(&entries);
        let tx = self.conn.transaction()?;
        tx.execute_batch(
            "DELETE FROM nodes; DELETE FROM links; DELETE FROM node_refs;
             DELETE FROM problems; DELETE FROM node_fts;",
        )?;
        let mut indexed = 0;
        for entry in &entries {
            if dups.contains(&entry.id) {
                insert_problem(&tx, &slug_dup_problem(entry))?;
                continue;
            }
            let content = fs::read_to_string(&entry.path)?;
            let made_node = insert_file_rows(
                &tx,
                &FileRecord {
                    id: &entry.id,
                    rel_path: &entry.rel_path,
                    mtime: entry.mtime,
                    size: entry.size,
                    content: &content,
                },
            )?;
            if made_node {
                indexed += 1;
            }
        }
        revalidate_cross(&tx, vault)?;
        recompute_entity_roles(&tx)?;
        let now = std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);
        tx.execute(
            "INSERT OR REPLACE INTO meta(key,value) VALUES
             ('vault_schema_version', ?1), ('last_full_build_at', ?2)",
            params![vault_schema.to_string(), now.to_string()],
        )?;
        let problem_count: usize =
            tx.query_row("SELECT COUNT(*) FROM problems", [], |r| r.get(0))?;
        tx.commit()?;
        let report = IndexReport { indexed, removed: 0, problem_count };
        tracing::info!(
            indexed = report.indexed,
            problems = report.problem_count,
            "full_build done"
        );
        Ok(report)
    }

    /// Diff (file_path, mtime) vault vs nodes table; reparse changed/new,
    /// delete vanished, revalidate cross-file problems (SD-6.1). Also the
    /// write-through path after app saves (plan decision 3).
    pub fn incremental(
        &mut self,
        vault: &chronos_core::vault::Vault,
    ) -> Result<IndexReport, crate::schema::IndexError> {
        let entries = vault.scan()?;
        let dups = duplicate_ids(&entries);
        let tx = self.conn.transaction()?;

        // current state: file_path -> (id, mtime, size)
        let mut by_path: HashMap<String, (String, i64, i64)> = {
            let mut stmt = tx.prepare("SELECT file_path, id, mtime, size FROM nodes")?;
            let rows = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    (r.get::<_, String>(1)?, r.get::<_, i64>(2)?, r.get::<_, i64>(3)?),
                ))
            })?;
            rows.collect::<Result<_, _>>()?
        };
        let scan_paths: HashSet<&str> = entries.iter().map(|e| e.rel_path.as_str()).collect();

        // removals first: collect paths to remove to avoid borrow conflict
        let to_remove: Vec<_> = by_path
            .keys()
            .filter(|p| !scan_paths.contains(p.as_str()))
            .cloned()
            .collect();
        let mut removed = 0;
        for path in &to_remove {
            let id = by_path[path].0.clone();
            delete_file_rows(&tx, &id, path)?;
            by_path.remove(path);
            removed += 1;
        }
        // problems of vanished files that never had a nodes row (parse failures)
        let problem_paths: Vec<String> = {
            let mut stmt = tx.prepare("SELECT DISTINCT file_path FROM problems")?;
            let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
            rows.collect::<Result<_, _>>()?
        };
        for path in problem_paths {
            if !scan_paths.contains(path.as_str()) {
                let id = path
                    .rsplit('/')
                    .next()
                    .unwrap_or(&path)
                    .trim_end_matches(".md");
                delete_file_rows(&tx, id, &path)?;
            }
        }

        let mut indexed = 0;
        for entry in &entries {
            if dups.contains(&entry.id) {
                delete_file_rows(&tx, &entry.id, &entry.rel_path)?;
                insert_problem(&tx, &slug_dup_problem(entry))?;
                continue;
            }
            match by_path.remove(&entry.rel_path) {
                // unchanged only when BOTH mtime and size match (mtime alone is
                // too coarse — see remediation-plan #3)
                Some((_, mtime, size)) if mtime == entry.mtime && size == entry.size => {}
                _ => {
                    let content = fs::read_to_string(&entry.path)?;
                    let made_node = write_file_rows(
                        &tx,
                        &FileRecord {
                            id: &entry.id,
                            rel_path: &entry.rel_path,
                            mtime: entry.mtime,
                            size: entry.size,
                            content: &content,
                        },
                    )?;
                    if made_node {
                        indexed += 1;
                    }
                }
            }
        }

        revalidate_cross(&tx, vault)?;
        recompute_entity_roles(&tx)?;
        let problem_count: usize =
            tx.query_row("SELECT COUNT(*) FROM problems", [], |r| r.get(0))?;
        tx.commit()?;
        let report = IndexReport { indexed, removed, problem_count };
        tracing::info!(
            indexed = report.indexed,
            removed = report.removed,
            problems = report.problem_count,
            "incremental done"
        );
        Ok(report)
    }
}

/// Delete + recompute every cross-file problem (plan decision 1).
/// E_SLUG_DUP is file-attached (written by build passes), not touched here.
pub(crate) fn revalidate_cross(conn: &Connection, vault: &Vault) -> Result<(), rusqlite::Error> {
    conn.execute(
        "DELETE FROM problems WHERE code IN
         ('E_RELATION_KIND','E_DUP_DIRECTION','E_LINK_DANGLING','W_ASSET_MISSING')",
        [],
    )?;
    let mut found: Vec<Problem> = Vec::new();

    let ids: HashSet<String> = {
        let mut stmt = conn.prepare("SELECT id FROM nodes")?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        rows.collect::<Result<_, _>>()?
    };
    let kinds: HashMap<String, (String, String)> = {
        // id -> (kind, file_path)
        let mut stmt = conn.prepare("SELECT id, kind, file_path FROM nodes")?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                (r.get::<_, String>(1)?, r.get::<_, String>(2)?),
            ))
        })?;
        rows.collect::<Result<_, _>>()?
    };

    // -- links: dangling targets/sources + relation table, from- and to-side
    let link_rows: Vec<(String, String, String, String)> = {
        let mut stmt = conn.prepare("SELECT from_id, to_id, relation, sources FROM links")?;
        let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?;
        rows.collect::<Result<_, _>>()?
    };
    let pair_set: HashSet<(String, String, String)> = link_rows
        .iter()
        .map(|(f, t, r, _)| (f.clone(), t.clone(), r.clone()))
        .collect();

    for (from, to, rel_str, sources) in &link_rows {
        let Some((from_kind, path)) = kinds.get(from) else {
            continue;
        };
        let path = path.as_str();

        if !ids.contains(to) {
            found.push(Problem::new(
                ProblemCode::LinkDangling,
                path,
                Some(from),
                format!("link target '{to}' does not exist"),
            ));
        }
        let srcs: Vec<String> = serde_json::from_str(sources).unwrap_or_default();
        for s in &srcs {
            if !ids.contains(s) {
                found.push(Problem::new(
                    ProblemCode::LinkDangling,
                    path,
                    Some(from),
                    format!("link source '{s}' does not exist"),
                ));
            }
        }

        let (Some(rel), Some(fk)) = (Relation::from_str(rel_str), Kind::from_str(from_kind)) else {
            continue;
        };
        if !rel.allowed_from(fk) {
            found.push(Problem::new(
                ProblemCode::RelationKind,
                path,
                Some(from),
                format!(
                    "{} cannot originate from a {} (§5.6)",
                    rel.as_str(),
                    fk.as_str()
                ),
            ));
        } else if let Some(tk) = kinds.get(to).and_then(|(k, _)| Kind::from_str(k))
            && !rel.allowed(fk, tk)
        {
            found.push(Problem::new(
                ProblemCode::RelationKind,
                path,
                Some(from),
                format!(
                    "{} cannot point from {} to {} ('{to}', §5.6)",
                    rel.as_str(),
                    fk.as_str(),
                    tk.as_str()
                ),
            ));
        }

        // duplicate direction: flag once per pair, on the lexicographically
        // smaller endpoint (related_to is symmetric per SD-5.1; same-relation
        // reversal of any relation is the §5.6 both-directions error)
        if from < to && pair_set.contains(&(to.clone(), from.clone(), rel_str.clone())) {
            found.push(Problem::new(
                ProblemCode::DupDirection,
                path,
                Some(from),
                format!(
                    "'{}' stored in both directions between '{from}' and '{to}'",
                    rel_str
                ),
            ));
        }
    }

    // -- node_refs: dangling entities[]/concepts[]
    {
        let mut stmt = conn.prepare(
            "SELECT r.node_id, r.ref_id, r.ref_field, n.file_path
             FROM node_refs r JOIN nodes n ON n.id = r.node_id",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
            ))
        })?;
        for row in rows {
            let (node_id, ref_id, field, path) = row?;
            if !ids.contains(&ref_id) {
                found.push(Problem::new(
                    ProblemCode::LinkDangling,
                    path.as_str(),
                    Some(&node_id),
                    format!("{field} ref '{ref_id}' does not exist"),
                ));
            }
        }
    }

    // -- documents whose file_path asset is gone
    {
        let mut stmt = conn.prepare(
            "SELECT id, file_path, json_extract(meta, '$.file_path') FROM nodes
             WHERE kind = 'document' AND json_extract(meta, '$.file_path') IS NOT NULL",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        })?;
        for row in rows {
            let (id, path, asset) = row?;
            if !vault.root().join(&asset).exists() {
                found.push(Problem::new(
                    ProblemCode::AssetMissing,
                    path.as_str(),
                    Some(&id),
                    format!("attached file '{asset}' not found in vault"),
                ));
            }
        }
    }

    for p in &found {
        insert_problem(conn, p)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::schema::Index;

    fn index_one(content: &str, id: &str, rel_path: &str) -> Index {
        let index = Index::open_in_memory().unwrap();
        write_file_rows(
            &index.conn,
            &FileRecord {
                id,
                rel_path,
                mtime: 100,
                size: 0,
                content,
            },
        )
        .unwrap();
        index
    }

    #[test]
    fn event_row_has_date_columns() {
        let y = "---\nkind: event\ntitle: Cuban Missile Crisis\ndate: 1962\ntags: [cold-war]\n---\nbody\n";
        let index = index_one(y, "cuban-missile-crisis", "events/cuban-missile-crisis.md");
        let (kind, title, raw, sk, ske, ongoing, prec, circa, tags): (
            String,
            String,
            String,
            i64,
            i64,
            i64,
            String,
            i64,
            String,
        ) = index
            .conn
            .query_row(
                "SELECT kind,title,date_raw,sort_key,sort_key_end,ongoing,precision,circa,tags
                 FROM nodes WHERE id='cuban-missile-crisis'",
                [],
                |r| {
                    Ok((
                        r.get(0)?,
                        r.get(1)?,
                        r.get(2)?,
                        r.get(3)?,
                        r.get(4)?,
                        r.get(5)?,
                        r.get(6)?,
                        r.get(7)?,
                        r.get(8)?,
                    ))
                },
            )
            .unwrap();
        assert_eq!(kind, "event");
        assert_eq!(title, "Cuban Missile Crisis");
        assert_eq!(raw, "1962");
        assert_eq!(sk, -2_922); // anchors from chronos-core tests
        assert_eq!(ske, -2_558);
        assert_eq!(ongoing, 0);
        assert_eq!(prec, "year");
        assert_eq!(circa, 0);
        assert_eq!(tags, "[\"cold-war\"]");
    }

    #[test]
    fn ongoing_range_and_circa() {
        let y = "---\nkind: event\ntitle: War\nstart_date: 2022-02-24\nend_date: \"\"\n---\n";
        let index = index_one(y, "war", "events/war.md");
        let (raw, ongoing): (String, i64) = index
            .conn
            .query_row(
                "SELECT date_raw, ongoing FROM nodes WHERE id='war'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(raw, "2022-02-24/..");
        assert_eq!(ongoing, 1);

        let y = "---\nkind: event\ntitle: Old\ndate: 194X~\n---\n";
        let index = index_one(y, "old", "events/old.md");
        let (prec, circa): (String, i64) = index
            .conn
            .query_row(
                "SELECT precision, circa FROM nodes WHERE id='old'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(prec, "decade");
        assert_eq!(circa, 1);
    }

    #[test]
    fn kind_meta_json() {
        let y = "---\nkind: entity\nname: OpenAI\ntype: org\naliases: [Open AI]\n---\n";
        let index = index_one(y, "openai", "entities/openai.md");
        let meta: String = index
            .conn
            .query_row("SELECT meta FROM nodes WHERE id='openai'", [], |r| r.get(0))
            .unwrap();
        let v: serde_json::Value = serde_json::from_str(&meta).unwrap();
        assert_eq!(v["type"], "org");
        assert_eq!(v["aliases"][0], "Open AI");

        let y = "---\nkind: document\ntitle: Paper\nurl: https://x.example\npublished_date: 2017-06-12\n---\n";
        let index = index_one(y, "paper", "documents/paper.md");
        let meta: String = index
            .conn
            .query_row("SELECT meta FROM nodes WHERE id='paper'", [], |r| r.get(0))
            .unwrap();
        let v: serde_json::Value = serde_json::from_str(&meta).unwrap();
        assert_eq!(v["url"], "https://x.example");
        assert_eq!(v["published_raw"], "2017-06-12");
        assert_eq!(v["published_sort_key"], 17_329);

        let y = "---\nkind: claim\nstatement: S\nstatus: contested\n---\n";
        let index = index_one(y, "s", "claims/s.md");
        let meta: String = index
            .conn
            .query_row("SELECT meta FROM nodes WHERE id='s'", [], |r| r.get(0))
            .unwrap();
        assert!(meta.contains("contested"), "{meta}");
    }

    #[test]
    fn links_refs_and_fts_rows() {
        let y = "---\nkind: event\ntitle: T\ndate: 1962\nconcepts: [scaling]\nlinks:\n  - to: other\n    relation: causes\n    confidence: likely\n    sources: [paper]\n  - to: openai\n    relation: involves\n---\nSearchable body.\n";
        let index = index_one(y, "t", "events/t.md");
        let (to, rel, conf, sources): (String, String, String, String) = index
            .conn
            .query_row(
                "SELECT to_id, relation, confidence, sources FROM links WHERE from_id='t'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .unwrap();
        assert_eq!(
            (to.as_str(), rel.as_str(), conf.as_str()),
            ("other", "causes", "likely")
        );
        assert_eq!(sources, "[\"paper\"]");

        let refs: i64 = index
            .conn
            .query_row(
                "SELECT COUNT(*) FROM node_refs WHERE node_id='t'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(refs, 1); // concepts only — entities are derived from involves links, not node_refs

        let hit: String = index
            .conn
            .query_row(
                "SELECT id FROM node_fts WHERE node_fts MATCH 'searchable'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(hit, "t");
    }

    #[test]
    fn parse_failure_indexes_problems_and_raw_fts() {
        let index = index_one("no frontmatter at all", "broken", "events/broken.md");
        let nodes: i64 = index
            .conn
            .query_row("SELECT COUNT(*) FROM nodes", [], |r| r.get(0))
            .unwrap();
        assert_eq!(nodes, 0);
        let (code, path): (String, String) = index
            .conn
            .query_row("SELECT code, file_path FROM problems", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .unwrap();
        assert_eq!(code, "E_YAML_PARSE");
        assert_eq!(path, "events/broken.md");
        // worst case (SD-5.4): raw content searchable
        let hit: String = index
            .conn
            .query_row(
                "SELECT id FROM node_fts WHERE node_fts MATCH 'frontmatter'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(hit, "broken");
    }

    #[test]
    fn relation_kind_parse_problems_are_filtered() {
        // from-side violation: entity cannot 'causes' — flagged by the cross
        // pass (Task 5), NOT stored as a parse problem (plan decision 1)
        let y =
            "---\nkind: entity\nname: O\ntype: org\nlinks:\n  - to: x\n    relation: causes\n---\n";
        let index = index_one(y, "o", "entities/o.md");
        let n: i64 = index
            .conn
            .query_row(
                "SELECT COUNT(*) FROM problems WHERE code='E_RELATION_KIND'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(n, 0);
    }

    #[test]
    fn reindex_replaces_all_rows() {
        let index = Index::open_in_memory().unwrap();
        let v1 = "---\nkind: event\ntitle: V1\ndate: 1962\nlinks:\n  - to: a\n    relation: causes\n---\nold body\n";
        let v2 = "---\nkind: event\ntitle: V2\ndate: 1963\n---\nnew body\n";
        for content in [v1, v2] {
            write_file_rows(
                &index.conn,
                &FileRecord {
                    id: "e",
                    rel_path: "events/e.md",
                    mtime: 1,
                    size: 0,
                    content,
                },
            )
            .unwrap();
        }
        let title: String = index
            .conn
            .query_row("SELECT title FROM nodes WHERE id='e'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(title, "V2");
        let links: i64 = index
            .conn
            .query_row("SELECT COUNT(*) FROM links", [], |r| r.get(0))
            .unwrap();
        assert_eq!(links, 0, "old link rows replaced");
        let fts: i64 = index
            .conn
            .query_row("SELECT COUNT(*) FROM node_fts", [], |r| r.get(0))
            .unwrap();
        assert_eq!(fts, 1, "exactly one FTS row after reindex");
    }

    fn codes(index: &Index) -> Vec<String> {
        let mut stmt = index
            .conn
            .prepare("SELECT code FROM problems ORDER BY code")
            .unwrap();
        stmt.query_map([], |r| r.get::<_, String>(0))
            .unwrap()
            .map(Result::unwrap)
            .collect()
    }

    #[test]
    fn cross_pass_flags_dangling_targets_sources_and_refs() {
        let (_dir, vault) = crate::testutil::vault_with(&[(
            "events/t.md",
            "---\nkind: event\ntitle: T\ndate: 1962\nlinks:\n  - to: ghost-event\n    relation: causes\n    sources: [ghost-doc]\n  - to: ghost-entity\n    relation: involves\n---\n",
        )]);
        let index = Index::open_in_memory().unwrap();
        write_file_rows(
            &index.conn,
            &FileRecord {
                id: "t",
                rel_path: "events/t.md",
                mtime: 1,
                size: 0,
                content: &std::fs::read_to_string(vault.root().join("events/t.md")).unwrap(),
            },
        )
        .unwrap();
        revalidate_cross(&index.conn, &vault).unwrap();
        assert_eq!(
            codes(&index),
            vec!["E_LINK_DANGLING", "E_LINK_DANGLING", "E_LINK_DANGLING"],
            "link target + source + involves-entity target all dangle"
        );
        let sev: String = index
            .conn
            .query_row("SELECT DISTINCT severity FROM problems", [], |r| r.get(0))
            .unwrap();
        assert_eq!(sev, "warning");
    }

    #[test]
    fn cross_pass_relation_kind_both_sides() {
        let files: &[(&str, &str)] = &[
            // from-side violation: entity cannot 'causes'
            (
                "entities/o.md",
                "---\nkind: entity\nname: O\ntype: org\nlinks:\n  - to: e1\n    relation: causes\n---\n",
            ),
            // to-side violation: involves must point at an entity, not an event
            (
                "events/e1.md",
                "---\nkind: event\ntitle: E1\ndate: 1962\nlinks:\n  - to: e2\n    relation: involves\n---\n",
            ),
            (
                "events/e2.md",
                "---\nkind: event\ntitle: E2\ndate: 1963\n---\n",
            ),
        ];
        let (_dir, vault) = crate::testutil::vault_with(files);
        let index = Index::open_in_memory().unwrap();
        for (rel, _) in files {
            let id = rel.rsplit('/').next().unwrap().trim_end_matches(".md");
            let content = std::fs::read_to_string(vault.root().join(rel)).unwrap();
            write_file_rows(
                &index.conn,
                &FileRecord {
                    id,
                    rel_path: rel,
                    mtime: 1,
                    size: 0,
                    content: &content,
                },
            )
            .unwrap();
        }
        revalidate_cross(&index.conn, &vault).unwrap();
        let n: i64 = index
            .conn
            .query_row(
                "SELECT COUNT(*) FROM problems WHERE code='E_RELATION_KIND'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(n, 2, "{:?}", codes(&index));
        // pass is idempotent: rerun does not duplicate rows
        // (e1 and e2 both exist, so there are no dangling rows — total is 2)
        revalidate_cross(&index.conn, &vault).unwrap();
        let n2: i64 = index
            .conn
            .query_row("SELECT COUNT(*) FROM problems", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n2, 2);
    }

    #[test]
    fn cross_pass_duplicate_direction() {
        let files: &[(&str, &str)] = &[
            (
                "entities/a.md",
                "---\nkind: entity\nname: A\ntype: org\nlinks:\n  - to: b\n    relation: related_to\n---\n",
            ),
            (
                "entities/b.md",
                "---\nkind: entity\nname: B\ntype: org\nlinks:\n  - to: a\n    relation: related_to\n---\n",
            ),
        ];
        let (_dir, vault) = crate::testutil::vault_with(files);
        let index = Index::open_in_memory().unwrap();
        for (rel, _) in files {
            let id = rel.rsplit('/').next().unwrap().trim_end_matches(".md");
            let content = std::fs::read_to_string(vault.root().join(rel)).unwrap();
            write_file_rows(
                &index.conn,
                &FileRecord {
                    id,
                    rel_path: rel,
                    mtime: 1,
                    size: 0,
                    content: &content,
                },
            )
            .unwrap();
        }
        revalidate_cross(&index.conn, &vault).unwrap();
        let n: i64 = index
            .conn
            .query_row(
                "SELECT COUNT(*) FROM problems WHERE code='E_DUP_DIRECTION'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(n, 1, "one problem per pair, not two: {:?}", codes(&index));
    }

    #[test]
    fn cross_pass_asset_missing() {
        let (_dir, vault) = crate::testutil::vault_with(&[(
            "documents/d.md",
            "---\nkind: document\ntitle: D\nfile_path: assets/nope.pdf\n---\n",
        )]);
        let index = Index::open_in_memory().unwrap();
        let content = std::fs::read_to_string(vault.root().join("documents/d.md")).unwrap();
        write_file_rows(
            &index.conn,
            &FileRecord {
                id: "d",
                rel_path: "documents/d.md",
                mtime: 1,
                size: 0,
                content: &content,
            },
        )
        .unwrap();
        revalidate_cross(&index.conn, &vault).unwrap();
        assert_eq!(codes(&index), vec!["W_ASSET_MISSING"]);

        // create the asset; rerun; problem clears (SD-11.2 problems lifecycle)
        std::fs::write(vault.root().join("assets/nope.pdf"), b"x").unwrap();
        revalidate_cross(&index.conn, &vault).unwrap();
        assert!(codes(&index).is_empty());
    }

    fn sample_files() -> Vec<(&'static str, &'static str)> {
        vec![
            (
                "events/pyramid.md",
                "---\nkind: event\ntitle: Pyramid\ndate: \"-2599\"\n---\n",
            ),
            (
                "events/launch.md",
                "---\nkind: event\ntitle: Launch\ndate: 2022-11-30\nlinks:\n  - to: openai\n    relation: involves\n---\n",
            ),
            (
                "entities/openai.md",
                "---\nkind: entity\nname: OpenAI\ntype: org\n---\n",
            ),
            ("events/broken.md", "not a node"),
        ]
    }

    #[test]
    fn full_build_indexes_vault_and_validates() {
        let (_dir, vault) = crate::testutil::vault_with(&sample_files());
        let mut index = Index::open_in_memory().unwrap();
        let report = index.full_build(&vault).unwrap();
        assert_eq!(
            report.indexed, 3,
            "broken file parses to problems, not a node"
        );
        assert_eq!(report.removed, 0);
        assert_eq!(report.problem_count, 1, "{:?}", codes(&index));

        let n: i64 = index
            .conn
            .query_row("SELECT COUNT(*) FROM nodes", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 3);

        // rebuild is idempotent
        let report2 = index.full_build(&vault).unwrap();
        assert_eq!(report2.indexed, 3);
        let n2: i64 = index
            .conn
            .query_row("SELECT COUNT(*) FROM problems", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n2, 1);

        // meta keys recorded (SD-6.2)
        let vs: String = index
            .conn
            .query_row(
                "SELECT value FROM meta WHERE key='vault_schema_version'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(vs, "1");
        let built: String = index
            .conn
            .query_row(
                "SELECT value FROM meta WHERE key='last_full_build_at'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert!(built.parse::<i64>().unwrap() > 0);
    }

    #[test]
    fn full_build_flags_slug_collisions_and_indexes_neither() {
        let mut files = sample_files();
        files.push((
            "claims/launch.md",
            "---\nkind: claim\nstatement: S\nstatus: open\n---\n",
        ));
        let (_dir, vault) = crate::testutil::vault_with(&files);
        let mut index = Index::open_in_memory().unwrap();
        let report = index.full_build(&vault).unwrap();
        assert_eq!(
            report.indexed, 2,
            "both 'launch' files skipped (plan decision 2)"
        );
        let dup: i64 = index
            .conn
            .query_row(
                "SELECT COUNT(*) FROM problems WHERE code='E_SLUG_DUP'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(dup, 2, "one problem per colliding file");
        // launch's entity ref vanished with it; openai must NOT be flagged
        let n: i64 = index
            .conn
            .query_row("SELECT COUNT(*) FROM nodes WHERE id='launch'", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(n, 0);
    }

    #[test]
    fn incremental_noop_when_nothing_changed() {
        let (_dir, vault) = crate::testutil::vault_with(&sample_files());
        let mut index = Index::open_in_memory().unwrap();
        index.full_build(&vault).unwrap();
        let report = index.incremental(&vault).unwrap();
        assert_eq!((report.indexed, report.removed), (0, 0));
    }

    #[test]
    fn incremental_picks_up_modify_add_remove() {
        let (dir, vault) = crate::testutil::vault_with(&sample_files());
        let mut index = Index::open_in_memory().unwrap();
        index.full_build(&vault).unwrap();

        // modify (force-mtime-diff: second-granularity mtimes may not tick)
        std::fs::write(
            dir.path().join("events/pyramid.md"),
            "---\nkind: event\ntitle: Great Pyramid\ndate: \"-2599\"\n---\n",
        )
        .unwrap();
        index
            .conn
            .execute("UPDATE nodes SET mtime = mtime - 10 WHERE id='pyramid'", [])
            .unwrap();
        // add
        std::fs::write(
            dir.path().join("concepts/scaling.md"),
            "---\nkind: concept\nname: Scaling\n---\n",
        )
        .unwrap();
        // remove
        std::fs::remove_file(dir.path().join("entities/openai.md")).unwrap();

        let report = index.incremental(&vault).unwrap();
        assert_eq!(report.indexed, 2, "pyramid + scaling");
        assert_eq!(report.removed, 1, "openai");

        let title: String = index
            .conn
            .query_row("SELECT title FROM nodes WHERE id='pyramid'", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(title, "Great Pyramid");
        // launch's involves link to openai now dangles — cross pass reran
        let dangle: i64 = index
            .conn
            .query_row(
                "SELECT COUNT(*) FROM problems WHERE code='E_LINK_DANGLING'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(dangle, 1);
    }

    #[test]
    fn incremental_clears_problems_of_removed_broken_file() {
        let (dir, vault) = crate::testutil::vault_with(&sample_files());
        let mut index = Index::open_in_memory().unwrap();
        let report = index.full_build(&vault).unwrap();
        assert_eq!(report.problem_count, 1, "broken.md yaml problem");

        std::fs::remove_file(dir.path().join("events/broken.md")).unwrap();
        let report = index.incremental(&vault).unwrap();
        assert_eq!(report.problem_count, 0, "{:?}", codes(&index));
        // its FTS fallback row is gone too
        let fts: i64 = index
            .conn
            .query_row("SELECT COUNT(*) FROM node_fts WHERE id='broken'", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(fts, 0);
    }

    #[test]
    fn incremental_handles_kind_move() {
        let (dir, vault) = crate::testutil::vault_with(&sample_files());
        let mut index = Index::open_in_memory().unwrap();
        index.full_build(&vault).unwrap();

        // events/pyramid.md -> concepts/pyramid.md (hand-edit scenario)
        std::fs::remove_file(dir.path().join("events/pyramid.md")).unwrap();
        std::fs::write(
            dir.path().join("concepts/pyramid.md"),
            "---\nkind: concept\nname: Pyramid\n---\n",
        )
        .unwrap();
        index.incremental(&vault).unwrap();
        let (kind, path): (String, String) = index
            .conn
            .query_row(
                "SELECT kind, file_path FROM nodes WHERE id='pyramid'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(kind, "concept");
        assert_eq!(path, "concepts/pyramid.md");
        let n: i64 = index
            .conn
            .query_row("SELECT COUNT(*) FROM nodes WHERE id='pyramid'", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(n, 1, "exactly one row after the move");
    }
}
