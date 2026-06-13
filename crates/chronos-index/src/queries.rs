//! Read-only query surface (SD-6.3). M0 scope: list, detail, problems.
//! query_timeline lands M1, local_graph M2, search M3.

use chronos_core::model::Kind;
use serde::{Deserialize, Serialize};

use crate::schema::{Index, IndexError};

/// The one filter payload shared by list_nodes / query_timeline / search and
/// persisted by a Lens (SD-6.3).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Filters {
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub entities: Vec<String>,
    #[serde(default)]
    pub concepts: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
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

#[derive(Debug, Clone, Serialize)]
pub struct Page<T> {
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
        clauses.push(
            "EXISTS (SELECT 1 FROM json_each(nodes.tags) je WHERE je.value = ?)".into(),
        );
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
            ("entities/openai.md", "---\nkind: entity\nname: OpenAI\ntype: org\n---\n"),
            ("concepts/scaling.md", "---\nkind: concept\nname: Scaling\n---\n"),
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
        assert_eq!(ids, vec!["pyramid", "funding", "launch", "openai", "scaling"]);
        assert!(page.items[0].sort_key.unwrap() < -1_000_000);
        assert_eq!(page.items[0].tags, vec!["ancient".to_string()]);
    }

    #[test]
    fn list_filters_by_kind_and_tag() {
        let (_dir, index) = built_index();
        let page = index
            .list_nodes(Some(chronos_core::model::Kind::Event), &Filters::default(), 100, 0)
            .unwrap();
        assert_eq!(page.total, 3);

        let f = Filters { tags: vec!["ai".into()], ..Default::default() };
        let page = index.list_nodes(None, &f, 100, 0).unwrap();
        assert_eq!(page.total, 1);
        assert_eq!(page.items[0].id, "launch");
    }

    #[test]
    fn entity_filter_unions_refs_and_involves_links() {
        let (_dir, index) = built_index();
        // launch references openai via entities[]; funding via an involves link
        let f = Filters { entities: vec!["openai".into()], ..Default::default() };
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
}
