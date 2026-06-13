//! Read-only query surface (SD-6.3). M0 scope: list, detail, problems.
//! query_timeline lands M1, local_graph M2, search M3.

use chronos_core::model::Kind;
use chronos_core::problem::{Problem, ProblemCode};
use serde::{Deserialize, Serialize};

use crate::schema::{Index, IndexError};

/// The one filter payload shared by list_nodes / query_timeline / search and
/// persisted by a Lens (SD-6.3).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct Filters {
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub entities: Vec<String>,
    #[serde(default)]
    pub concepts: Vec<String>,
}

/// A timeline viewport window in signed days-from-epoch (the same unit as
/// `sort_key`). Half-open math is handled in SQL via overlap (SD-8.3).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct TimelineWindow {
    pub start: i64,
    pub end: i64,
}

/// One drawable mark. Lean by design — the timeline renders thousands, so this
/// carries only what the canvas pipeline needs (no tags/meta/file_path).
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
pub struct TimelineMark {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub sort_key: i64,
    pub sort_key_end: i64,
    pub ongoing: bool,
    pub precision: Option<String>,
    pub circa: bool,
}

/// `query_timeline` result. `truncated` is set when the safety cap clipped the
/// window (frontend should narrow the window or zoom in).
#[derive(Debug, Clone, Serialize, specta::Type)]
pub struct TimelineSlice {
    pub marks: Vec<TimelineMark>,
    pub window: TimelineWindow,
    pub truncated: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct NodeSummary {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub date_raw: Option<String>,
    pub sort_key: Option<i64>,
    pub sort_key_end: Option<i64>,
    pub ongoing: bool,
    pub precision: Option<String>,
    pub circa: bool,
    pub tags: Vec<String>,
    pub meta: serde_json::Value,
    pub file_path: String,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
pub struct Page<T: serde::Serialize + specta::Type> {
    pub items: Vec<T>,
    pub total: i64,
}

const SUMMARY_COLS: &str = "id, kind, title, date_raw, sort_key, sort_key_end,
                            ongoing, precision, circa, tags, meta, file_path";

pub(crate) fn row_to_summary(r: &rusqlite::Row) -> Result<NodeSummary, rusqlite::Error> {
    let tags_json: String = r.get(9)?;
    let meta_json: String = r.get(10)?;
    Ok(NodeSummary {
        id: r.get(0)?,
        kind: r.get(1)?,
        title: r.get(2)?,
        date_raw: r.get(3)?,
        sort_key: r.get(4)?,
        sort_key_end: r.get(5)?,
        ongoing: r.get::<_, i64>(6)? != 0,
        precision: r.get(7)?,
        circa: r.get::<_, i64>(8)? != 0,
        tags: serde_json::from_str(&tags_json).unwrap_or_default(),
        meta: serde_json::from_str(&meta_json).unwrap_or(serde_json::Value::Null),
        file_path: r.get(11)?,
    })
}

/// One edge as the Detail panel renders it: the other endpoint resolved to a
/// title when it exists (SD-7.2 get_node).
#[derive(Debug, Clone, Serialize, specta::Type)]
pub struct ResolvedLink {
    pub other_id: String,
    /// None = dangling target.
    pub other_title: Option<String>,
    pub other_kind: Option<String>,
    pub relation: String,
    pub role: Option<String>,
    pub confidence: Option<String>,
    pub note: Option<String>,
    pub sources: Vec<String>,
}

/// Indexed node detail. The markdown body is NOT here — bodies live in files
/// and FTS only (SD-6.2); plan 3's get_node command reads the file for it.
#[derive(Debug, Serialize, specta::Type)]
pub struct NodeRecord {
    pub summary: NodeSummary,
    pub entities: Vec<String>,
    pub concepts: Vec<String>,
    pub outbound: Vec<ResolvedLink>,
    pub inbound: Vec<ResolvedLink>,
    pub problems: Vec<Problem>,
}

fn row_to_link(r: &rusqlite::Row) -> Result<ResolvedLink, rusqlite::Error> {
    let sources_json: String = r.get(7)?;
    Ok(ResolvedLink {
        other_id: r.get(0)?,
        other_title: r.get(1)?,
        other_kind: r.get(2)?,
        relation: r.get(3)?,
        role: r.get(4)?,
        confidence: r.get(5)?,
        note: r.get(6)?,
        sources: serde_json::from_str(&sources_json).unwrap_or_default(),
    })
}

pub(crate) fn rows_to_problems(
    stmt: &mut rusqlite::Statement,
    params: impl rusqlite::Params,
) -> Result<Vec<Problem>, rusqlite::Error> {
    let rows = stmt.query_map(params, |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, Option<String>>(2)?,
            r.get::<_, String>(3)?,
        ))
    })?;
    let mut out = Vec::new();
    for row in rows {
        let (code, file_path, node_id, message) = row?;
        // unknown codes (future schema) are skipped, never a panic
        let Some(code) = ProblemCode::from_wire(&code) else {
            continue;
        };
        out.push(Problem::new(code, file_path, node_id.as_deref(), message));
    }
    Ok(out)
}

/// WHERE clause + positional string params for kind + Filters (SD-6.3:
/// entity/concept filters are the union of node_refs and link rows).
fn build_where(kind: Option<Kind>, f: &Filters) -> (String, Vec<String>) {
    let mut clauses = vec!["1=1".to_string()];
    let mut params: Vec<String> = Vec::new();
    if let Some(k) = kind {
        clauses.push("kind = ?".into());
        params.push(k.as_str().to_string());
    }
    for t in &f.tags {
        clauses.push("EXISTS (SELECT 1 FROM json_each(nodes.tags) je WHERE je.value = ?)".into());
        params.push(t.clone());
    }
    for e in &f.entities {
        clauses.push(
            "(EXISTS (SELECT 1 FROM node_refs r WHERE r.node_id = nodes.id
                      AND r.ref_field = 'entities' AND r.ref_id = ?)
              OR EXISTS (SELECT 1 FROM links l WHERE l.from_id = nodes.id
                      AND l.relation = 'involves' AND l.to_id = ?))"
                .into(),
        );
        params.push(e.clone());
        params.push(e.clone());
    }
    for c in &f.concepts {
        clauses.push(
            "(EXISTS (SELECT 1 FROM node_refs r WHERE r.node_id = nodes.id
                      AND r.ref_field = 'concepts' AND r.ref_id = ?)
              OR EXISTS (SELECT 1 FROM links l WHERE l.from_id = nodes.id
                      AND l.relation IN ('mentions','concerns') AND l.to_id = ?))"
                .into(),
        );
        params.push(c.clone());
        params.push(c.clone());
    }
    (clauses.join(" AND "), params)
}

impl Index {
    /// Library view query: sorted by sort_key then title, undated last (SD-7.2).
    pub fn list_nodes(
        &self,
        kind: Option<Kind>,
        filters: &Filters,
        limit: i64,
        offset: i64,
    ) -> Result<Page<NodeSummary>, IndexError> {
        let (where_sql, params) = build_where(kind, filters);
        let total: i64 = self.conn.query_row(
            &format!("SELECT COUNT(*) FROM nodes WHERE {where_sql}"),
            rusqlite::params_from_iter(&params),
            |r| r.get(0),
        )?;
        let sql = format!(
            "SELECT {SUMMARY_COLS} FROM nodes WHERE {where_sql}
             ORDER BY (sort_key IS NULL), sort_key, title
             LIMIT {limit} OFFSET {offset}"
        );
        let mut stmt = self.conn.prepare(&sql)?;
        let rows = stmt.query_map(rusqlite::params_from_iter(&params), row_to_summary)?;
        let items = rows.collect::<Result<Vec<_>, _>>()?;
        Ok(Page { items, total })
    }

    /// Problems panel feed (SD-7.2): errors first, then by file.
    pub fn list_problems(&self) -> Result<Vec<Problem>, IndexError> {
        let mut stmt = self.conn.prepare(
            "SELECT code, file_path, node_id, message FROM problems
             ORDER BY severity, file_path, id", // 'error' < 'warning' lexicographically
        )?;
        Ok(rows_to_problems(&mut stmt, [])?)
    }

    pub fn get_node(&self, id: &str) -> Result<Option<NodeRecord>, IndexError> {
        use rusqlite::OptionalExtension;
        let summary = self
            .conn
            .query_row(
                &format!("SELECT {SUMMARY_COLS} FROM nodes WHERE id = ?1"),
                [id],
                row_to_summary,
            )
            .optional()?;
        let Some(summary) = summary else {
            return Ok(None);
        };

        let refs = |field: &str| -> Result<Vec<String>, rusqlite::Error> {
            let mut stmt = self.conn.prepare(
                "SELECT ref_id FROM node_refs WHERE node_id = ?1 AND ref_field = ?2
                 ORDER BY ref_id",
            )?;
            let rows = stmt.query_map([id, field], |r| r.get(0))?;
            rows.collect()
        };

        let mut out_stmt = self.conn.prepare(
            "SELECT l.to_id, t.title, t.kind, l.relation, l.role, l.confidence,
                    l.note, l.sources
             FROM links l LEFT JOIN nodes t ON t.id = l.to_id
             WHERE l.from_id = ?1 ORDER BY l.id",
        )?;
        let outbound = out_stmt
            .query_map([id], row_to_link)?
            .collect::<Result<Vec<_>, _>>()?;

        let mut in_stmt = self.conn.prepare(
            "SELECT l.from_id, f.title, f.kind, l.relation, l.role, l.confidence,
                    l.note, l.sources
             FROM links l JOIN nodes f ON f.id = l.from_id
             WHERE l.to_id = ?1 ORDER BY l.id",
        )?;
        let inbound = in_stmt
            .query_map([id], row_to_link)?
            .collect::<Result<Vec<_>, _>>()?;

        let mut p_stmt = self.conn.prepare(
            "SELECT code, file_path, node_id, message FROM problems
             WHERE node_id = ?1 OR file_path = ?2 ORDER BY id",
        )?;
        let problems = rows_to_problems(&mut p_stmt, [id, summary.file_path.as_str()])?;

        Ok(Some(NodeRecord {
            entities: refs("entities")?,
            concepts: refs("concepts")?,
            summary,
            outbound,
            inbound,
            problems,
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::schema::Index;

    fn built_index() -> (tempfile::TempDir, Index) {
        let files: &[(&str, &str)] = &[
            (
                "events/pyramid.md",
                "---\nkind: event\ntitle: Pyramid\ndate: \"-2599\"\ntags: [ancient]\n---\n",
            ),
            (
                "events/launch.md",
                "---\nkind: event\ntitle: Launch\ndate: 2022-11-30\ntags: [ai]\nentities: [openai]\n---\n",
            ),
            (
                "events/funding.md",
                "---\nkind: event\ntitle: Funding\ndate: 2019-07\nlinks:\n  - to: openai\n    relation: involves\n---\n",
            ),
            (
                "entities/openai.md",
                "---\nkind: entity\nname: OpenAI\ntype: org\n---\n",
            ),
            (
                "concepts/scaling.md",
                "---\nkind: concept\nname: Scaling\n---\n",
            ),
        ];
        let (dir, vault) = crate::testutil::vault_with(files);
        let mut index = Index::open_in_memory().unwrap();
        index.full_build(&vault).unwrap();
        (dir, index)
    }

    #[test]
    fn list_orders_by_sort_key_bce_first_undated_last() {
        let (_dir, index) = built_index();
        let page = index.list_nodes(None, &Filters::default(), 100, 0).unwrap();
        assert_eq!(page.total, 5);
        let ids: Vec<&str> = page.items.iter().map(|n| n.id.as_str()).collect();
        // dated ascending (BCE first), then undated ordered by title
        assert_eq!(
            ids,
            vec!["pyramid", "funding", "launch", "openai", "scaling"]
        );
        assert!(page.items[0].sort_key.unwrap() < -1_000_000);
        assert_eq!(page.items[0].tags, vec!["ancient".to_string()]);
    }

    #[test]
    fn list_filters_by_kind_and_tag() {
        let (_dir, index) = built_index();
        let page = index
            .list_nodes(
                Some(chronos_core::model::Kind::Event),
                &Filters::default(),
                100,
                0,
            )
            .unwrap();
        assert_eq!(page.total, 3);

        let f = Filters {
            tags: vec!["ai".into()],
            ..Default::default()
        };
        let page = index.list_nodes(None, &f, 100, 0).unwrap();
        assert_eq!(page.total, 1);
        assert_eq!(page.items[0].id, "launch");
    }

    #[test]
    fn entity_filter_unions_refs_and_involves_links() {
        let (_dir, index) = built_index();
        // launch references openai via entities[]; funding via an involves link
        let f = Filters {
            entities: vec!["openai".into()],
            ..Default::default()
        };
        let page = index.list_nodes(None, &f, 100, 0).unwrap();
        let ids: Vec<&str> = page.items.iter().map(|n| n.id.as_str()).collect();
        assert_eq!(ids, vec!["funding", "launch"], "union semantics (SD-6.3)");
    }

    #[test]
    fn pagination_caps_items_but_reports_total() {
        let (_dir, index) = built_index();
        let page = index.list_nodes(None, &Filters::default(), 2, 1).unwrap();
        assert_eq!(page.total, 5);
        assert_eq!(page.items.len(), 2);
        assert_eq!(page.items[0].id, "funding", "offset 1 skips pyramid");
    }

    #[test]
    fn get_node_resolves_links_both_directions() {
        let files: &[(&str, &str)] = &[
            (
                "events/a.md",
                "---\nkind: event\ntitle: A\ndate: 1960\nlinks:\n  - to: b\n    relation: causes\n    note: chain\n  - to: ghost\n    relation: causes\n---\n",
            ),
            (
                "events/b.md",
                "---\nkind: event\ntitle: B\ndate: 1961\n---\n",
            ),
        ];
        let (_dir, vault) = crate::testutil::vault_with(files);
        let mut index = Index::open_in_memory().unwrap();
        index.full_build(&vault).unwrap();

        let a = index.get_node("a").unwrap().unwrap();
        assert_eq!(a.summary.title, "A");
        assert_eq!(a.outbound.len(), 2);
        let live = a.outbound.iter().find(|l| l.other_id == "b").unwrap();
        assert_eq!(live.other_title.as_deref(), Some("B"));
        assert_eq!(live.other_kind.as_deref(), Some("event"));
        assert_eq!(live.relation, "causes");
        assert_eq!(live.note.as_deref(), Some("chain"));
        let ghost = a.outbound.iter().find(|l| l.other_id == "ghost").unwrap();
        assert!(ghost.other_title.is_none(), "dangling target has no title");
        // a's dangling link shows up among a's problems
        assert!(
            a.problems
                .iter()
                .any(|p| p.code == chronos_core::problem::ProblemCode::LinkDangling),
            "{:?}",
            a.problems
        );

        let b = index.get_node("b").unwrap().unwrap();
        assert_eq!(b.inbound.len(), 1);
        assert_eq!(b.inbound[0].other_id, "a");
        assert_eq!(b.inbound[0].other_title.as_deref(), Some("A"));

        assert!(index.get_node("nope").unwrap().is_none());
    }

    #[test]
    fn list_problems_orders_errors_first() {
        let files: &[(&str, &str)] = &[
            ("events/broken.md", "not a node"),
            (
                "events/dangler.md",
                "---\nkind: event\ntitle: D\ndate: 1970\nlinks:\n  - to: ghost\n    relation: causes\n---\n",
            ),
        ];
        let (_dir, vault) = crate::testutil::vault_with(files);
        let mut index = Index::open_in_memory().unwrap();
        index.full_build(&vault).unwrap();
        let problems = index.list_problems().unwrap();
        assert_eq!(problems.len(), 2);
        assert_eq!(
            problems[0].severity,
            chronos_core::problem::Severity::Error,
            "errors sort before warnings"
        );
        assert_eq!(problems[0].file_path, "events/broken.md");
        assert_eq!(
            problems[1].code,
            chronos_core::problem::ProblemCode::LinkDangling
        );
    }

    #[test]
    fn get_node_carries_entity_and_concept_refs() {
        let files: &[(&str, &str)] = &[
            (
                "events/e.md",
                "---\nkind: event\ntitle: E\ndate: 1970\nentities: [x]\nconcepts: [y]\n---\n",
            ),
            (
                "entities/x.md",
                "---\nkind: entity\nname: X\ntype: org\n---\n",
            ),
            ("concepts/y.md", "---\nkind: concept\nname: Y\n---\n"),
        ];
        let (_dir, vault) = crate::testutil::vault_with(files);
        let mut index = Index::open_in_memory().unwrap();
        index.full_build(&vault).unwrap();
        let e = index.get_node("e").unwrap().unwrap();
        assert_eq!(e.entities, vec!["x".to_string()]);
        assert_eq!(e.concepts, vec!["y".to_string()]);
    }
}
