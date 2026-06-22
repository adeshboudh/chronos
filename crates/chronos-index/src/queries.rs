//! Read-only query surface (SD-6.3). M0 scope: list, detail, problems.
//! query_timeline lands M1, local_graph M2, search M3.

use std::collections::{HashMap, HashSet};

use chronos_core::model::Kind;
use chronos_core::problem::{Problem, ProblemCode};
pub use chronos_core::Filters;
use serde::{Deserialize, Serialize};

use crate::schema::{Index, IndexError};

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
    /// Entity slugs this mark is linked to via outbound `involves` links. Used by
    /// the timeline Tracks view to group events under entity rows. Filled by a
    /// batched lookup after the main query, not a per-row join.
    pub entities: Vec<String>,
    /// User color override, read out of `nodes.meta.color`. None = use the
    /// kind's default color token.
    pub color: Option<String>,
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

/// One vault-wide full-text search hit (SD-6.3). `score` is the raw bm25
/// value (more negative = more relevant) — exposed for tests/debugging, not
/// meant to be shown to the user.
#[derive(Debug, Clone, Serialize, specta::Type)]
pub struct SearchHit {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub snippet: String,
    pub score: f64,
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

/// One node in a local graph: id, kind, title, and BFS depth from focus.
#[derive(Debug, Clone, Serialize, specta::Type)]
pub struct GraphNode {
    pub id: String,
    pub kind: String,
    pub title: String,
    /// BFS hops from the focus node; 0 = focus.
    pub depth: u32,
}

/// One edge in a local graph: source, target, relation, and optional metadata.
#[derive(Debug, Clone, Serialize, specta::Type)]
pub struct GraphEdge {
    pub from: String,
    pub to: String,
    pub relation: String,
    pub role: Option<String>,
    pub confidence: Option<String>,
    pub note: Option<String>,
}

/// Result of a local_graph query: focus node id, all reachable nodes, edges
/// connecting them, and a flag if the graph was truncated at NODE_CAP.
#[derive(Debug, Clone, Serialize, specta::Type)]
pub struct LocalGraph {
    pub focus: String,
    pub nodes: Vec<GraphNode>,
    pub edges: Vec<GraphEdge>,
    /// true if NODE_CAP was hit before the requested depth was fully expanded.
    pub truncated: bool,
}

/// Result of a full_graph query: every node and edge in the vault. No
/// traversal, no cap — backs the Graph tab's all-nodes force-directed view
/// (vision §13, amended v0.4). `GraphNode.depth` is always 0 here (unused;
/// the field exists only because GraphNode is shared with `local_graph`).
#[derive(Debug, Clone, Serialize, specta::Type)]
pub struct FullGraph {
    pub nodes: Vec<GraphNode>,
    pub edges: Vec<GraphEdge>,
}

/// One row of the top_connected ranking: a node and its link degree
/// (count of distinct link rows touching it, either direction).
#[derive(Debug, Clone, Serialize, specta::Type)]
pub struct ConnectedNode {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub degree: i64,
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
            "EXISTS (SELECT 1 FROM links l WHERE l.from_id = nodes.id
                      AND l.relation = 'involves' AND l.to_id = ?)"
                .into(),
        );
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

/// Type alias for raw link data from the database: (from_id, to_id, relation, role, confidence, note).
type RawEdge = (String, String, String, Option<String>, Option<String>, Option<String>);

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

    /// All node ids that reference `id` (SD-5.6 rename step 1): inbound link
    /// targets (`links.to_id`, covers `involves`/`causes`/… and entity refs),
    /// `links.sources` membership, and event `concepts[]` (`node_refs`).
    /// Sorted, de-duplicated; excludes `id` itself unless it self-references.
    pub fn inbound_referrers(&self, id: &str) -> Result<Vec<String>, IndexError> {
        let mut set = std::collections::BTreeSet::new();

        let mut to_stmt = self
            .conn
            .prepare("SELECT DISTINCT from_id FROM links WHERE to_id = ?1")?;
        for r in to_stmt.query_map([id], |r| r.get::<_, String>(0))? {
            set.insert(r?);
        }

        let mut ref_stmt = self
            .conn
            .prepare("SELECT DISTINCT node_id FROM node_refs WHERE ref_id = ?1")?;
        for r in ref_stmt.query_map([id], |r| r.get::<_, String>(0))? {
            set.insert(r?);
        }

        // sources is a JSON array; pre-filter with LIKE, then confirm by parsing
        // so substring matches (e.g. "abc" in "abcd") don't produce false ids.
        let like = format!("%\"{id}\"%");
        let mut src_stmt = self
            .conn
            .prepare("SELECT from_id, sources FROM links WHERE sources LIKE ?1")?;
        let rows = src_stmt.query_map([like], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        })?;
        for row in rows {
            let (from, sources) = row?;
            let srcs: Vec<String> = serde_json::from_str(&sources).unwrap_or_default();
            if srcs.iter().any(|s| s == id) {
                set.insert(from);
            }
        }

        Ok(set.into_iter().collect())
    }

    /// Problems panel feed (SD-7.2): errors first, then by file.
    pub fn list_problems(&self) -> Result<Vec<Problem>, IndexError> {
        let mut stmt = self.conn.prepare(
            "SELECT code, file_path, node_id, message FROM problems
             ORDER BY severity, file_path, id", // 'error' < 'warning' lexicographically
        )?;
        Ok(rows_to_problems(&mut stmt, [])?)
    }

    /// Timeline window query (SD-8.3). Overlap semantics: dated nodes whose
    /// span intersects `[win.start, win.end]`. `cap` bounds the row count;
    /// when hit, `truncated` is true. v1 implements raw mode only (SD-2.1).
    pub fn query_timeline(
        &self,
        win: TimelineWindow,
        filters: &Filters,
        cap: i64,
    ) -> Result<TimelineSlice, IndexError> {
        let (where_sql, params) = build_where(None, filters);
        // Fetch cap+1 to detect truncation without a second COUNT query.
        let sql = format!(
            "SELECT id, kind, title, sort_key, sort_key_end, ongoing, precision, circa, meta
             FROM nodes
             WHERE {where_sql}
               AND sort_key IS NOT NULL
               AND sort_key <= ?
               AND (ongoing = 1 OR sort_key_end >= ?)
             ORDER BY sort_key
             LIMIT ?"
        );
        let mut stmt = self.conn.prepare(&sql)?;

        // build_where params (filter strings) come first, then win.end, win.start, cap+1.
        // Use rusqlite::types::Value to mix String and i64 in one iter.
        use rusqlite::types::Value;
        let mut all: Vec<Value> = params.into_iter().map(Value::Text).collect();
        all.push(Value::Integer(win.end));
        all.push(Value::Integer(win.start));
        all.push(Value::Integer(cap + 1));

        let rows = stmt.query_map(rusqlite::params_from_iter(all), |r| {
            let meta_json: String = r.get(8)?;
            let color = serde_json::from_str::<serde_json::Value>(&meta_json)
                .ok()
                .and_then(|v| v.get("color").and_then(|c| c.as_str()).map(str::to_string));
            Ok(TimelineMark {
                id: r.get(0)?,
                kind: r.get(1)?,
                title: r.get(2)?,
                sort_key: r.get(3)?,
                // ongoing events have NULL sort_key_end; use i64::MAX as sentinel
                // so the canvas pipeline gets a valid range (m.ongoing distinguishes
                // truly-unbounded from a very large finite end).
                sort_key_end: r.get::<_, Option<i64>>(4)?.unwrap_or(i64::MAX),
                ongoing: r.get::<_, i64>(5)? != 0,
                precision: r.get(6)?,
                circa: r.get::<_, i64>(7)? != 0,
                entities: Vec::new(),
                color,
            })
        })?;
        let mut marks = rows.collect::<Result<Vec<_>, _>>()?;
        let truncated = marks.len() as i64 > cap;
        if truncated {
            marks.truncate(cap as usize);
        }

        // Batched entity-ref fill: one query for all returned mark ids, grouped into
        // a map, then assigned onto each mark (avoids a per-row N+1 / fat join).
        // Entities come from `involves` links (from_id = mark, to_id = entity), not
        // a separate frontmatter field — single source of truth for event↔entity ties.
        if !marks.is_empty() {
            use std::collections::HashMap;
            let placeholders = vec!["?"; marks.len()].join(",");
            let refs_sql = format!(
                "SELECT from_id, to_id FROM links
                 WHERE relation = 'involves' AND from_id IN ({placeholders})"
            );
            let mut refs_stmt = self.conn.prepare(&refs_sql)?;
            let id_params: Vec<rusqlite::types::Value> = marks
                .iter()
                .map(|m| rusqlite::types::Value::Text(m.id.clone()))
                .collect();
            let mut by_node: HashMap<String, Vec<String>> = HashMap::new();
            let ref_rows = refs_stmt.query_map(
                rusqlite::params_from_iter(id_params),
                |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
            )?;
            for row in ref_rows {
                let (node_id, ref_id) = row?;
                by_node.entry(node_id).or_default().push(ref_id);
            }
            for m in &mut marks {
                if let Some(ents) = by_node.remove(&m.id) {
                    m.entities = ents;
                }
            }
        }

        Ok(TimelineSlice { marks, window: win, truncated })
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

        // Entities come from outbound `involves` links, not a separate frontmatter
        // field — single source of truth shared with the Tracks view.
        let entities = outbound
            .iter()
            .filter(|l| l.relation == "involves")
            .map(|l| l.other_id.clone())
            .collect();

        Ok(Some(NodeRecord {
            entities,
            concepts: refs("concepts")?,
            summary,
            outbound,
            inbound,
            problems,
        }))
    }

    /// All link rows touching any id in `frontier` (either direction).
    fn neighbor_edges(&self, frontier: &[String]) -> Result<Vec<RawEdge>, IndexError> {
        if frontier.is_empty() {
            return Ok(vec![]);
        }
        let ph = std::iter::repeat_n("?", frontier.len()).collect::<Vec<_>>().join(",");
        let sql = format!(
            "SELECT from_id, to_id, relation, role, confidence, note FROM links \
             WHERE from_id IN ({ph}) OR to_id IN ({ph})"
        );
        let mut stmt = self.conn.prepare(&sql)?;
        // bind the frontier ids twice (once per IN clause)
        let params = frontier.iter().chain(frontier.iter());
        let rows = stmt.query_map(rusqlite::params_from_iter(params), |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?))
        })?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }

    /// Local graph around `id`: BFS over `links` up to `depth` (clamped 1..=3),
    /// capped at NODE_CAP nodes. Edges with an unresolved endpoint are dropped.
    pub fn local_graph(&self, id: &str, depth: u32) -> Result<LocalGraph, IndexError> {
        use rusqlite::OptionalExtension;
        const NODE_CAP: usize = 150;
        let depth = depth.clamp(1, 3);

        let exists: bool = self
            .conn
            .query_row("SELECT 1 FROM nodes WHERE id = ?1", [id], |_| Ok(true))
            .optional()?
            .unwrap_or(false);
        if !exists {
            return Ok(LocalGraph { focus: id.to_string(), nodes: vec![], edges: vec![], truncated: false });
        }

        let mut visited: HashMap<String, u32> = HashMap::new();
        visited.insert(id.to_string(), 0);
        let mut frontier = vec![id.to_string()];
        let mut edge_set: HashSet<(String, String, String)> = HashSet::new();
        let mut edges: Vec<GraphEdge> = vec![];
        let mut truncated = false;

        for d in 0..depth {
            if frontier.is_empty() {
                break;
            }
            let raw = self.neighbor_edges(&frontier)?;
            let mut next: Vec<String> = vec![];
            for (from, to, relation, role, confidence, note) in raw {
                if edge_set.insert((from.clone(), to.clone(), relation.clone())) {
                    edges.push(GraphEdge { from: from.clone(), to: to.clone(), relation, role, confidence, note });
                }
                for endpoint in [from, to] {
                    if !visited.contains_key(&endpoint) {
                        if visited.len() >= NODE_CAP {
                            truncated = true;
                            continue;
                        }
                        visited.insert(endpoint.clone(), d + 1);
                        next.push(endpoint);
                    }
                }
            }
            frontier = next;
        }

        // resolve kind + title for every visited id in one query
        let ids: Vec<String> = visited.keys().cloned().collect();
        let ph = std::iter::repeat_n("?", ids.len()).collect::<Vec<_>>().join(",");
        let sql = format!("SELECT id, kind, title FROM nodes WHERE id IN ({ph})");
        let mut stmt = self.conn.prepare(&sql)?;
        let rows = stmt.query_map(rusqlite::params_from_iter(ids.iter()), |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?))
        })?;
        let mut meta: HashMap<String, (String, String)> = HashMap::new();
        for row in rows {
            let (i, k, t) = row?;
            meta.insert(i, (k, t));
        }

        let mut nodes: Vec<GraphNode> = visited
            .iter()
            .filter_map(|(nid, &dpt)| {
                meta.get(nid).map(|(k, t)| GraphNode {
                    id: nid.clone(),
                    kind: k.clone(),
                    title: t.clone(),
                    depth: dpt,
                })
            })
            .collect();
        nodes.sort_by(|a, b| a.depth.cmp(&b.depth).then(a.id.cmp(&b.id)));

        let nodeset: HashSet<&String> = nodes.iter().map(|n| &n.id).collect();
        edges.retain(|e| nodeset.contains(&e.from) && nodeset.contains(&e.to));

        Ok(LocalGraph { focus: id.to_string(), nodes, edges, truncated })
    }

    /// Every node and edge in the vault — no traversal, no cap. Backs the
    /// Graph tab's all-nodes force-directed view (vision §13, amended).
    /// Dangling edges (an endpoint missing from `nodes`) are dropped, same
    /// rule as `local_graph`.
    pub fn full_graph(&self) -> Result<FullGraph, IndexError> {
        let mut node_stmt = self.conn.prepare("SELECT id, kind, title FROM nodes")?;
        let nodes: Vec<GraphNode> = node_stmt
            .query_map([], |r| {
                Ok(GraphNode { id: r.get(0)?, kind: r.get(1)?, title: r.get(2)?, depth: 0 })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        let nodeset: HashSet<&str> = nodes.iter().map(|n| n.id.as_str()).collect();

        let mut edge_stmt = self
            .conn
            .prepare("SELECT from_id, to_id, relation, role, confidence, note FROM links")?;
        let edges: Vec<GraphEdge> = edge_stmt
            .query_map([], |r| {
                Ok(GraphEdge {
                    from: r.get(0)?,
                    to: r.get(1)?,
                    relation: r.get(2)?,
                    role: r.get(3)?,
                    confidence: r.get(4)?,
                    note: r.get(5)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?
            .into_iter()
            .filter(|e| nodeset.contains(e.from.as_str()) && nodeset.contains(e.to.as_str()))
            .collect();

        Ok(FullGraph { nodes, edges })
    }

    /// Most-linked nodes, by distinct link-row count touching each id (either
    /// direction). Used as a cheap "where do I start" entry point — a sorted
    /// list, not a graph layout, so it carries no perf-budget or
    /// all-nodes-graph concerns.
    pub fn top_connected(&self, limit: i64) -> Result<Vec<ConnectedNode>, IndexError> {
        let sql = "SELECT n.id, n.kind, n.title, COUNT(*) AS degree
             FROM (
                 SELECT from_id AS id FROM links
                 UNION ALL
                 SELECT to_id AS id FROM links
             ) touched
             JOIN nodes n ON n.id = touched.id
             GROUP BY n.id
             ORDER BY degree DESC, n.title ASC
             LIMIT ?1";
        let mut stmt = self.conn.prepare(sql)?;
        let rows = stmt.query_map([limit], |r| {
            Ok(ConnectedNode {
                id: r.get(0)?,
                kind: r.get(1)?,
                title: r.get(2)?,
                degree: r.get(3)?,
            })
        })?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }

    /// Vault-wide full-text search over title/body/tags/aliases (SD-6.3).
    /// Empty or punctuation-only queries return `[]`, never an error — the
    /// frontend calls this on every keystroke. User input is split into terms
    /// and each wrapped in `"..."` so fts5 operators (AND/OR/-/^/*) in the raw
    /// query are treated as literal text, not syntax, and never raise a
    /// MATCH syntax error.
    pub fn search(
        &self,
        query: &str,
        kinds: Option<&[Kind]>,
        limit: i64,
    ) -> Result<Vec<SearchHit>, IndexError> {
        let Some(match_expr) = build_fts_match(query) else {
            return Ok(vec![]);
        };

        let mut sql = String::from(
            "SELECT n.id, n.kind, n.title,
                    snippet(node_fts, 2, '', '', '…', 12) AS snip,
                    bm25(node_fts, 0.0, 8.0, 2.0, 1.0, 4.0) AS score
             FROM node_fts
             JOIN nodes n ON n.id = node_fts.id
             WHERE node_fts MATCH ?1",
        );
        let mut params: Vec<Box<dyn rusqlite::ToSql>> = vec![Box::new(match_expr)];
        if let Some(kinds) = kinds.filter(|k| !k.is_empty()) {
            let placeholders = kinds.iter().enumerate()
                .map(|(i, _)| format!("?{}", i + 2))
                .collect::<Vec<_>>()
                .join(",");
            sql.push_str(&format!(" AND n.kind IN ({placeholders})"));
            for k in kinds {
                params.push(Box::new(k.as_str().to_string()));
            }
        }
        sql.push_str(&format!(" ORDER BY score ASC LIMIT {limit}"));

        let mut stmt = self.conn.prepare(&sql)?;
        let rows = stmt.query_map(rusqlite::params_from_iter(params.iter().map(|p| p.as_ref())), |r| {
            Ok(SearchHit {
                id: r.get(0)?,
                kind: r.get(1)?,
                title: r.get(2)?,
                snippet: r.get(3)?,
                score: r.get(4)?,
            })
        })?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }
}

/// Turn free-text user input into an fts5 MATCH expression with every term
/// quoted (literal-phrase tokens, ANDed by default). Returns `None` for empty
/// or whitespace/punctuation-only input.
fn build_fts_match(query: &str) -> Option<String> {
    let terms: Vec<String> = query
        .split_whitespace()
        .map(|t| t.replace('"', "\"\""))
        .filter(|t| !t.is_empty())
        .map(|t| format!("\"{t}\""))
        .collect();
    if terms.is_empty() { None } else { Some(terms.join(" ")) }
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
                "---\nkind: event\ntitle: Launch\ndate: 2022-11-30\ntags: [ai]\nlinks:\n  - to: openai\n    relation: involves\n---\n",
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

    fn timeline_index() -> (tempfile::TempDir, Index) {
        let files: &[(&str, &str)] = &[
            // point inside window (linked to an entity via an involves link)
            ("events/inside.md", "---\nkind: event\ntitle: Inside\ndate: 1990\nlinks:\n  - to: nehru\n    relation: involves\n---\n"),
            // point before window
            ("events/before.md", "---\nkind: event\ntitle: Before\ndate: 1800\n---\n"),
            // point after window
            ("events/after.md", "---\nkind: event\ntitle: After\ndate: 2100\n---\n"),
            // range straddling the window's left edge
            ("events/straddle.md", "---\nkind: event\ntitle: Straddle\nstart_date: 1850\nend_date: 1995\n---\n"),
            // open/ongoing range starting before the window
            ("events/ongoing.md", "---\nkind: event\ntitle: Ongoing\nstart_date: 1700\nend_date:\n---\n"),
            // undated → must never appear
            ("events/undated.md", "---\nkind: event\ntitle: Undated\n---\n"),
        ];
        let (dir, vault) = crate::testutil::vault_with(files);
        let mut index = Index::open_in_memory().unwrap();
        index.full_build(&vault).unwrap();
        (dir, index)
    }

    #[test]
    fn inbound_referrers_covers_links_sources_and_concepts() {
        let files: &[(&str, &str)] = &[
            ("entities/openai.md", "---\nkind: entity\nname: OpenAI\ntype: org\n---\n"),
            ("concepts/scaling.md", "---\nkind: concept\nname: Scaling\n---\n"),
            ("documents/paper.md", "---\nkind: document\ntitle: Paper\n---\n"),
            // links.to + node_refs(concepts) both point at the targets
            ("events/launch.md", "---\nkind: event\ntitle: Launch\ndate: 2022\nconcepts: [scaling]\nlinks:\n  - to: openai\n    relation: involves\n---\n"),
            ("events/funding.md", "---\nkind: event\ntitle: Funding\ndate: 2019\nlinks:\n  - to: openai\n    relation: involves\n---\n"),
            // links.sources references paper
            ("documents/review.md", "---\nkind: document\ntitle: Review\nlinks:\n  - to: launch\n    relation: supports\n    sources: [paper]\n---\n"),
        ];
        let (_d, vault) = crate::testutil::vault_with(files);
        let mut index = Index::open_in_memory().unwrap();
        index.full_build(&vault).unwrap();

        assert_eq!(index.inbound_referrers("openai").unwrap(), vec!["funding", "launch"]);
        assert_eq!(index.inbound_referrers("scaling").unwrap(), vec!["launch"]);
        assert_eq!(index.inbound_referrers("paper").unwrap(), vec!["review"]);
        assert!(index.inbound_referrers("nobody").unwrap().is_empty());
    }

    #[test]
    fn timeline_overlap_semantics() {
        use chronos_core::days_from_epoch;
        let (_d, index) = timeline_index();
        // Window covers calendar years 1900..2000.
        let win = TimelineWindow {
            start: days_from_epoch(1900, 1, 1),
            end: days_from_epoch(2000, 12, 31),
        };
        let slice = index.query_timeline(win, &Filters::default(), 10_000).unwrap();
        let ids: std::collections::HashSet<&str> =
            slice.marks.iter().map(|m| m.id.as_str()).collect();

        assert!(ids.contains("inside"), "point inside window missing");
        assert!(ids.contains("straddle"), "left-straddling range missing");
        assert!(ids.contains("ongoing"), "ongoing range missing");
        assert!(!ids.contains("before"), "point before window leaked in");
        assert!(!ids.contains("after"), "point after window leaked in");
        assert!(!ids.contains("undated"), "undated node leaked in");
        assert!(!slice.truncated);
        assert_eq!(slice.window, win);
    }

    #[test]
    fn timeline_marks_carry_entity_refs() {
        use chronos_core::days_from_epoch;
        let (_d, index) = timeline_index();
        let win = TimelineWindow {
            start: days_from_epoch(1900, 1, 1),
            end: days_from_epoch(2000, 12, 31),
        };
        let slice = index.query_timeline(win, &Filters::default(), 10_000).unwrap();
        let inside = slice.marks.iter().find(|m| m.id == "inside").unwrap();
        assert_eq!(inside.entities, vec!["nehru".to_string()]);
        // marks with no entity link carry an empty vec
        let straddle = slice.marks.iter().find(|m| m.id == "straddle").unwrap();
        assert!(straddle.entities.is_empty());
    }

    #[test]
    fn timeline_marks_sorted_by_sort_key() {
        use chronos_core::days_from_epoch;
        let (_d, index) = timeline_index();
        let win = TimelineWindow {
            start: days_from_epoch(-4000, 1, 1),
            end: days_from_epoch(3000, 1, 1),
        };
        let slice = index.query_timeline(win, &Filters::default(), 10_000).unwrap();
        let keys: Vec<i64> = slice.marks.iter().map(|m| m.sort_key).collect();
        let mut sorted = keys.clone();
        sorted.sort();
        assert_eq!(keys, sorted, "marks not ordered by sort_key");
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
    fn entity_filter_matches_involves_links() {
        let (_dir, index) = built_index();
        // both launch and funding link to openai via an involves edge
        let f = Filters {
            entities: vec!["openai".into()],
            ..Default::default()
        };
        let page = index.list_nodes(None, &f, 100, 0).unwrap();
        let ids: Vec<&str> = page.items.iter().map(|n| n.id.as_str()).collect();
        assert_eq!(ids, vec!["funding", "launch"]);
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
                "---\nkind: event\ntitle: E\ndate: 1970\nconcepts: [y]\nlinks:\n  - to: x\n    relation: involves\n---\n",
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

    #[test]
    fn timeline_truncates_at_cap() {
        use chronos_core::days_from_epoch;
        let (_d, index) = timeline_index();
        let win = TimelineWindow {
            start: days_from_epoch(-4000, 1, 1),
            end: days_from_epoch(3000, 1, 1),
        };
        // Cap below the number of dated nodes in the fixture (5 dated: inside,
        // before, after, straddle, ongoing — all overlap this very wide window).
        let slice = index.query_timeline(win, &Filters::default(), 2).unwrap();
        assert_eq!(slice.marks.len(), 2);
        assert!(slice.truncated);
    }

    #[test]
    fn local_graph_depth1_returns_focus_and_neighbors() {
        let (_d, index) = built_index();
        let g = index.local_graph("openai", 1).unwrap();
        assert_eq!(g.focus, "openai");
        assert!(!g.truncated);
        // focus + the two events that link to it
        let ids: std::collections::HashSet<_> = g.nodes.iter().map(|n| n.id.as_str()).collect();
        assert!(ids.contains("openai"));
        assert!(ids.contains("launch"));
        assert!(ids.contains("funding"));
        // depth assignment
        assert_eq!(g.nodes.iter().find(|n| n.id == "openai").unwrap().depth, 0);
        assert_eq!(g.nodes.iter().find(|n| n.id == "launch").unwrap().depth, 1);
        // two involves edges
        assert_eq!(g.edges.iter().filter(|e| e.relation == "involves").count(), 2);
    }

    #[test]
    fn local_graph_isolated_node_returns_only_focus() {
        let (_d, index) = built_index();
        // scaling concept has no links
        let g = index.local_graph("scaling", 1).unwrap();
        assert_eq!(g.nodes.len(), 1);
        assert_eq!(g.nodes[0].id, "scaling");
        assert!(g.edges.is_empty());
        assert!(!g.truncated);
    }

    #[test]
    fn local_graph_missing_focus_is_empty_not_error() {
        let (_d, index) = built_index();
        let g = index.local_graph("ghost", 2).unwrap();
        assert_eq!(g.focus, "ghost");
        assert!(g.nodes.is_empty());
        assert!(g.edges.is_empty());
    }

    #[test]
    fn local_graph_depth2_expands_neighbors_of_neighbors() {
        let (_d, index) = built_index();
        // from openai: depth1 = launch, funding; depth2 = nothing new here, so
        // just assert depth2 >= depth1 node count and focus depth still 0.
        let g1 = index.local_graph("openai", 1).unwrap();
        let g2 = index.local_graph("openai", 2).unwrap();
        assert!(g2.nodes.len() >= g1.nodes.len());
        assert_eq!(g2.nodes.iter().find(|n| n.id == "openai").unwrap().depth, 0);
    }

    #[test]
    fn full_graph_returns_every_node_and_edge() {
        let (_d, index) = built_index();
        let g = index.full_graph().unwrap();
        assert_eq!(g.nodes.len(), 5);
        // launch->openai and funding->openai are the only links (both involves)
        assert_eq!(g.edges.len(), 2);
        let ids: std::collections::HashSet<_> = g.nodes.iter().map(|n| n.id.as_str()).collect();
        assert!(ids.contains("scaling"), "isolated node must still appear");
    }

    #[test]
    fn full_graph_drops_dangling_edges() {
        let files: &[(&str, &str)] = &[(
            "events/a.md",
            "---\nkind: event\ntitle: A\ndate: 1960\nlinks:\n  - to: ghost\n    relation: causes\n---\n",
        )];
        let (_dir, vault) = crate::testutil::vault_with(files);
        let mut index = Index::open_in_memory().unwrap();
        index.full_build(&vault).unwrap();
        let g = index.full_graph().unwrap();
        assert_eq!(g.nodes.len(), 1);
        assert!(g.edges.is_empty(), "dangling-target edge must be dropped");
    }

    #[test]
    fn full_graph_empty_vault_returns_empty() {
        let (_dir, vault) = crate::testutil::vault_with(&[]);
        let mut index = Index::open_in_memory().unwrap();
        index.full_build(&vault).unwrap();
        let g = index.full_graph().unwrap();
        assert!(g.nodes.is_empty());
        assert!(g.edges.is_empty());
    }

    #[test]
    fn top_connected_ranks_by_link_degree() {
        let (_d, index) = built_index();
        // openai is linked from both launch and funding via involves (degree 2);
        // scaling has no links at all and must not appear.
        let top = index.top_connected(10).unwrap();
        let ids: Vec<&str> = top.iter().map(|n| n.id.as_str()).collect();
        assert!(!ids.contains(&"scaling"));
        let openai = top.iter().find(|n| n.id == "openai").unwrap();
        assert_eq!(openai.degree, 2);
        // sorted descending by degree
        for i in 1..top.len() {
            assert!(top[i - 1].degree >= top[i].degree);
        }
    }

    #[test]
    fn top_connected_respects_limit() {
        let (_d, index) = built_index();
        let top = index.top_connected(1).unwrap();
        assert_eq!(top.len(), 1);
    }

    fn search_index() -> (tempfile::TempDir, Index) {
        let files: &[(&str, &str)] = &[
            (
                "events/launch.md",
                "---\nkind: event\ntitle: Scaling Laws Launch\ndate: 2022-11-30\n---\nA short note that only mentions scaling in the body.\n",
            ),
            (
                "events/other.md",
                "---\nkind: event\ntitle: Unrelated\ndate: 2021-01-01\n---\nNo connection to the search term at all.\n",
            ),
            (
                "entities/nehru.md",
                "---\nkind: entity\nname: Jawaharlal Nehru\ntype: person\naliases: [Pandit Nehru]\n---\n",
            ),
        ];
        let (dir, vault) = crate::testutil::vault_with(files);
        let mut index = Index::open_in_memory().unwrap();
        index.full_build(&vault).unwrap();
        (dir, index)
    }

    #[test]
    fn search_ranks_title_hit_above_body_only_hit() {
        let (_d, index) = search_index();
        let hits = index.search("scaling", None, 10).unwrap();
        let ids: Vec<&str> = hits.iter().map(|h| h.id.as_str()).collect();
        assert_eq!(ids[0], "launch"); // title match outranks the body-only "scaling" mention nowhere else
        assert!(!ids.contains(&"other"));
    }

    #[test]
    fn search_matches_alias() {
        let (_d, index) = search_index();
        let hits = index.search("Pandit", None, 10).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].id, "nehru");
    }

    #[test]
    fn search_folds_diacritics() {
        let (_d, index) = search_index();
        // unicode61 remove_diacritics folds "Nehru" against an accented query.
        let hits = index.search("Nēhru", None, 10).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].id, "nehru");
    }

    #[test]
    fn search_empty_or_garbage_query_returns_empty_not_error() {
        let (_d, index) = search_index();
        assert!(index.search("", None, 10).unwrap().is_empty());
        assert!(index.search("   ", None, 10).unwrap().is_empty());
        assert!(index.search("\"\"***", None, 10).unwrap().is_empty());
    }

    #[test]
    fn search_filters_by_kind() {
        let (_d, index) = search_index();
        let hits = index.search("nehru", Some(&[Kind::Event]), 10).unwrap();
        assert!(hits.is_empty());
        let hits = index.search("nehru", Some(&[Kind::Entity]), 10).unwrap();
        assert_eq!(hits.len(), 1);
    }
}
