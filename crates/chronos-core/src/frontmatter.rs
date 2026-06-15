//! The only module that touches YAML (SD file-structure rule).

/// Split `---\n<yaml>\n---\n<body>` into (yaml, body).
/// Returns None when delimiters are missing/unclosed (caller emits E_YAML_PARSE).
pub fn split_frontmatter(content: &str) -> Option<(&str, &str)> {
    let rest = content
        .strip_prefix("---\n")
        .or_else(|| content.strip_prefix("---\r\n"))?;
    let mut offset = 0;
    for line in rest.split_inclusive('\n') {
        if line.trim_end_matches(['\r', '\n']) == "---" {
            let yaml = &rest[..offset];
            let body = &rest[offset + line.len()..];
            return Some((yaml, body));
        }
        offset += line.len();
    }
    None
}

use serde::{Deserialize, Deserializer};
use serde_yaml_ng::Value;

/// Deserialize a YAML scalar (string or integer) to `Option<String>`.
/// Needed because bare years like `date: 1962` parse as YAML integers.
fn de_opt_str<'de, D: Deserializer<'de>>(d: D) -> Result<Option<String>, D::Error> {
    let v: Option<Value> = Option::deserialize(d)?;
    Ok(v.map(|v| match v {
        Value::String(s) => s,
        Value::Number(n) => n.to_string(),
        other => other.as_str().unwrap_or("").to_string(),
    }))
}

use crate::edtf::Edtf;
use crate::model::{
    Claim, ClaimStatus, Concept, Confidence, Document, Entity, EntityType, Event, EventDate,
    Extras, Kind, Link, Node, Relation, RolePeriod,
};
use crate::problem::{Problem, ProblemCode};

#[derive(Debug)]
pub struct ParseOutcome {
    pub node: Option<Node>,
    pub problems: Vec<Problem>,
}

#[derive(Deserialize, Default)]
struct RawLink {
    to: Option<String>,
    relation: Option<String>,
    role: Option<String>,
    confidence: Option<String>,
    note: Option<String>,
    #[serde(default)]
    sources: Vec<String>,
    #[serde(flatten)]
    extra: Extras,
}

#[derive(Deserialize)]
struct RawEvent {
    title: Option<String>,
    #[serde(default, deserialize_with = "de_opt_str")]
    date: Option<String>,
    #[serde(default, deserialize_with = "de_opt_str")]
    start_date: Option<String>,
    #[serde(default, deserialize_with = "de_opt_str")]
    end_date: Option<String>,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default)]
    entities: Vec<String>,
    #[serde(default)]
    concepts: Vec<String>,
    #[serde(default)]
    links: Vec<RawLink>,
    #[serde(flatten)]
    extra: Extras,
}

#[derive(Deserialize)]
struct RawDocument {
    title: Option<String>,
    url: Option<String>,
    archived_url: Option<String>,
    file_path: Option<String>,
    #[serde(default, deserialize_with = "de_opt_str")]
    published_date: Option<String>,
    source: Option<String>,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default)]
    links: Vec<RawLink>,
    #[serde(flatten)]
    extra: Extras,
}

#[derive(Deserialize)]
struct RawRole {
    role: Option<String>,
    #[serde(default, deserialize_with = "de_opt_str")]
    start: Option<String>,
    #[serde(default, deserialize_with = "de_opt_str")]
    end: Option<String>,
}

#[derive(Deserialize)]
struct RawEntity {
    name: Option<String>,
    #[serde(default)]
    aliases: Vec<String>,
    #[serde(rename = "type")]
    entity_type: Option<String>,
    #[serde(default, deserialize_with = "de_opt_str")]
    birth_date: Option<String>,
    #[serde(default, deserialize_with = "de_opt_str")]
    death_date: Option<String>,
    #[serde(default)]
    roles: Vec<RawRole>,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default)]
    links: Vec<RawLink>,
    #[serde(flatten)]
    extra: Extras,
}

#[derive(Deserialize)]
struct RawConcept {
    name: Option<String>,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default)]
    links: Vec<RawLink>,
    #[serde(flatten)]
    extra: Extras,
}

#[derive(Deserialize)]
struct RawClaim {
    statement: Option<String>,
    status: Option<String>,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default)]
    links: Vec<RawLink>,
    #[serde(flatten)]
    extra: Extras,
}

struct Ctx<'a> {
    id: &'a str,
    file_path: &'a str,
    problems: Vec<Problem>,
}

impl Ctx<'_> {
    fn push(&mut self, code: ProblemCode, message: impl Into<String>) {
        self.problems
            .push(Problem::new(code, self.file_path, Some(self.id), message));
    }
}

/// Parse one node file. Never panics; never silently drops (SD-5.4).
pub fn parse_node(id: &str, file_path: &str, content: &str) -> ParseOutcome {
    let mut ctx = Ctx {
        id,
        file_path,
        problems: Vec::new(),
    };

    let Some((yaml, body)) = split_frontmatter(content) else {
        ctx.push(
            ProblemCode::YamlParse,
            "missing or unclosed frontmatter delimiters",
        );
        return ParseOutcome {
            node: None,
            problems: ctx.problems,
        };
    };

    let value: Value = match serde_yaml_ng::from_str(yaml) {
        Ok(v) => v,
        Err(e) => {
            ctx.push(ProblemCode::YamlParse, format!("invalid YAML: {e}"));
            return ParseOutcome {
                node: None,
                problems: ctx.problems,
            };
        }
    };

    let kind = match value.get("kind").and_then(Value::as_str) {
        Some(s) => match Kind::from_str(s) {
            Some(k) => k,
            None => {
                ctx.push(ProblemCode::Kind, format!("unknown kind: {s:?}"));
                return ParseOutcome {
                    node: None,
                    problems: ctx.problems,
                };
            }
        },
        None => {
            ctx.push(ProblemCode::Kind, "missing kind field");
            return ParseOutcome {
                node: None,
                problems: ctx.problems,
            };
        }
    };

    let node = match kind {
        Kind::Event => from_value::<RawEvent>(value, &mut ctx)
            .and_then(|raw| convert_event(raw, body, &mut ctx)),
        Kind::Document => from_value::<RawDocument>(value, &mut ctx)
            .and_then(|raw| convert_document(raw, body, &mut ctx)),
        Kind::Entity => from_value::<RawEntity>(value, &mut ctx)
            .and_then(|raw| convert_entity(raw, body, &mut ctx)),
        Kind::Concept => from_value::<RawConcept>(value, &mut ctx)
            .and_then(|raw| convert_concept(raw, body, &mut ctx)),
        Kind::Claim => from_value::<RawClaim>(value, &mut ctx)
            .and_then(|raw| convert_claim(raw, body, &mut ctx)),
    };

    if let Some(n) = &node {
        ctx.problems
            .extend(crate::validate::validate_node(n, ctx.file_path));
    }
    ParseOutcome {
        node,
        problems: ctx.problems,
    }
}

fn from_value<T: serde::de::DeserializeOwned>(value: Value, ctx: &mut Ctx) -> Option<T> {
    match serde_yaml_ng::from_value(value) {
        Ok(t) => Some(t),
        Err(e) => {
            ctx.push(ProblemCode::Field, format!("field type error: {e}"));
            None
        }
    }
}

fn clean_extra(mut extra: Extras) -> Extras {
    extra.remove("kind");
    extra
}

fn required(field: &'static str, v: Option<String>, ctx: &mut Ctx) -> Option<String> {
    match v {
        Some(s) if !s.trim().is_empty() => Some(s),
        _ => {
            ctx.push(
                ProblemCode::Field,
                format!("missing required field: {field}"),
            );
            None
        }
    }
}

fn parse_edtf_field(field: &'static str, raw: &str, ctx: &mut Ctx) -> Option<Edtf> {
    match Edtf::parse(raw) {
        Ok(e) => Some(e),
        Err(err) => {
            ctx.push(ProblemCode::Edtf, format!("{field}: {err}"));
            None
        }
    }
}

fn convert_links(raws: Vec<RawLink>, ctx: &mut Ctx) -> Vec<Link> {
    let mut out = Vec::new();
    for (i, raw) in raws.into_iter().enumerate() {
        let Some(to) = raw.to.filter(|t| !t.trim().is_empty()) else {
            ctx.push(ProblemCode::Field, format!("links[{i}]: missing 'to'"));
            continue;
        };
        let relation = match raw.relation.as_deref().and_then(Relation::from_str) {
            Some(r) => r,
            None => {
                ctx.push(
                    ProblemCode::Field,
                    format!(
                        "links[{i}]: unknown relation {:?}",
                        raw.relation.as_deref().unwrap_or("")
                    ),
                );
                continue;
            }
        };
        let confidence = match raw.confidence.as_deref() {
            None => None,
            Some("established") => Some(Confidence::Established),
            Some("likely") => Some(Confidence::Likely),
            Some("disputed") => Some(Confidence::Disputed),
            Some("speculative") => Some(Confidence::Speculative),
            Some(other) => {
                ctx.push(
                    ProblemCode::Field,
                    format!("links[{i}]: unknown confidence {other:?}"),
                );
                None
            }
        };
        out.push(Link {
            to,
            relation,
            role: raw.role,
            confidence,
            note: raw.note,
            sources: raw.sources,
            extra: raw.extra,
        });
    }
    out
}

fn build_event_date(raw: &RawEvent, ctx: &mut Ctx) -> Option<EventDate> {
    let empty = |o: &Option<String>| o.as_deref().is_none_or(|s| s.trim().is_empty());
    match (empty(&raw.date), empty(&raw.start_date)) {
        (false, false) => {
            ctx.push(
                ProblemCode::DateInvariant,
                "event has both date and start_date (§5.1)",
            );
            None
        }
        (true, true) => {
            ctx.push(
                ProblemCode::DateInvariant,
                "event has neither date nor start_date (§5.1)",
            );
            None
        }
        (false, true) => {
            let e = parse_edtf_field("date", raw.date.as_deref().unwrap(), ctx)?;
            Some(EventDate::Point(e))
        }
        (true, false) => {
            let start = parse_edtf_field("start_date", raw.start_date.as_deref().unwrap(), ctx)?;
            let end = match raw.end_date.as_deref() {
                None => None,
                Some(s) if s.trim().is_empty() => None,
                Some(s) => parse_edtf_field("end_date", s, ctx),
            };
            Some(EventDate::Range { start, end })
        }
    }
}

fn convert_event(raw: RawEvent, body: &str, ctx: &mut Ctx) -> Option<Node> {
    let title = required("title", raw.title.clone(), ctx)?;
    let date = build_event_date(&raw, ctx)?;
    Some(Node::Event(Event {
        id: ctx.id.to_string(),
        title,
        date,
        tags: raw.tags,
        entities: raw.entities,
        concepts: raw.concepts,
        links: convert_links(raw.links, ctx),
        body: body.to_string(),
        extra: clean_extra(raw.extra),
    }))
}

fn convert_document(raw: RawDocument, body: &str, ctx: &mut Ctx) -> Option<Node> {
    let title = required("title", raw.title, ctx)?;
    let published_date = match raw.published_date.as_deref() {
        None => None,
        Some(s) if s.trim().is_empty() => None,
        Some(s) => parse_edtf_field("published_date", s, ctx),
    };
    Some(Node::Document(Document {
        id: ctx.id.to_string(),
        title,
        url: raw.url,
        archived_url: raw.archived_url,
        file_path: raw.file_path,
        published_date,
        source: raw.source,
        tags: raw.tags,
        links: convert_links(raw.links, ctx),
        body: body.to_string(),
        extra: clean_extra(raw.extra),
    }))
}

fn convert_entity(raw: RawEntity, body: &str, ctx: &mut Ctx) -> Option<Node> {
    let name = required("name", raw.name, ctx)?;
    let entity_type = match raw.entity_type.as_deref() {
        Some("person") => EntityType::Person,
        Some("org") => EntityType::Org,
        Some("place") => EntityType::Place,
        Some("product") => EntityType::Product,
        Some("party") => EntityType::Party,
        Some("institution") => EntityType::Institution,
        Some(other) => {
            ctx.push(
                ProblemCode::Field,
                format!("unknown entity type: {other:?}"),
            );
            return None;
        }
        None => {
            ctx.push(ProblemCode::Field, "missing required field: type");
            return None;
        }
    };
    let birth_date = match raw.birth_date.as_deref() {
        None | Some("") => None,
        Some(s) => parse_edtf_field("birth_date", s, ctx),
    };
    let death_date = match raw.death_date.as_deref() {
        None | Some("") => None,
        Some(s) => parse_edtf_field("death_date", s, ctx),
    };
    let roles = raw
        .roles
        .into_iter()
        .filter_map(|r| {
            let role = required("role", r.role, ctx)?;
            let start = match r.start.as_deref() {
                None | Some("") => None,
                Some(s) => parse_edtf_field("role start", s, ctx),
            };
            let end = match r.end.as_deref() {
                None | Some("") => None,
                Some(s) => parse_edtf_field("role end", s, ctx),
            };
            Some(RolePeriod { role, start, end })
        })
        .collect();
    Some(Node::Entity(Entity {
        id: ctx.id.to_string(),
        name,
        aliases: raw.aliases,
        entity_type,
        birth_date,
        death_date,
        roles,
        tags: raw.tags,
        links: convert_links(raw.links, ctx),
        body: body.to_string(),
        extra: clean_extra(raw.extra),
    }))
}

fn convert_concept(raw: RawConcept, body: &str, ctx: &mut Ctx) -> Option<Node> {
    let name = required("name", raw.name, ctx)?;
    Some(Node::Concept(Concept {
        id: ctx.id.to_string(),
        name,
        tags: raw.tags,
        links: convert_links(raw.links, ctx),
        body: body.to_string(),
        extra: clean_extra(raw.extra),
    }))
}

fn convert_claim(raw: RawClaim, body: &str, ctx: &mut Ctx) -> Option<Node> {
    let statement = required("statement", raw.statement, ctx)?;
    let status = match raw.status.as_deref() {
        None | Some("open") => ClaimStatus::Open,
        Some("supported") => ClaimStatus::Supported,
        Some("contested") => ClaimStatus::Contested,
        Some("refuted") => ClaimStatus::Refuted,
        Some(other) => {
            ctx.push(
                ProblemCode::Field,
                format!("unknown claim status: {other:?}"),
            );
            ClaimStatus::Open
        }
    };
    Some(Node::Claim(Claim {
        id: ctx.id.to_string(),
        statement,
        status,
        tags: raw.tags,
        links: convert_links(raw.links, ctx),
        body: body.to_string(),
        extra: clean_extra(raw.extra),
    }))
}

use serde_yaml_ng::Mapping;

fn yv(s: &str) -> Value {
    Value::String(s.to_string())
}

fn insert_str(map: &mut Mapping, key: &str, val: &str) {
    map.insert(yv(key), yv(val));
}

fn insert_opt(map: &mut Mapping, key: &str, val: &Option<String>) {
    if let Some(v) = val {
        map.insert(yv(key), yv(v));
    }
}

fn insert_list(map: &mut Mapping, key: &str, items: &[String]) {
    if !items.is_empty() {
        map.insert(
            yv(key),
            Value::Sequence(items.iter().map(|s| yv(s)).collect()),
        );
    }
}

fn insert_links(map: &mut Mapping, links: &[Link]) {
    if links.is_empty() {
        return;
    }
    let seq = links
        .iter()
        .map(|l| serde_yaml_ng::to_value(l).expect("link serializes"))
        .collect();
    map.insert(yv("links"), Value::Sequence(seq));
}

fn insert_extras(map: &mut Mapping, extra: &Extras) {
    for (k, v) in extra {
        map.insert(yv(k), v.clone());
    }
}

/// Canonical form (SD-5.2): fixed field order per kind, extras appended in
/// sorted order, body byte-preserved. YAML comments in frontmatter do not survive.
pub fn serialize_node(node: &Node) -> String {
    let mut map = Mapping::new();
    insert_str(&mut map, "kind", node.kind().as_str());

    match node {
        Node::Event(e) => {
            insert_str(&mut map, "title", &e.title);
            match &e.date {
                EventDate::Point(d) => insert_str(&mut map, "date", d.raw()),
                EventDate::Range { start, end } => {
                    insert_str(&mut map, "start_date", start.raw());
                    match end {
                        Some(d) => insert_str(&mut map, "end_date", d.raw()),
                        None => insert_str(&mut map, "end_date", ""),
                    }
                }
            }
            insert_list(&mut map, "tags", &e.tags);
            insert_list(&mut map, "entities", &e.entities);
            insert_list(&mut map, "concepts", &e.concepts);
            insert_links(&mut map, &e.links);
            insert_extras(&mut map, &e.extra);
        }
        Node::Document(d) => {
            insert_str(&mut map, "title", &d.title);
            insert_opt(&mut map, "url", &d.url);
            insert_opt(&mut map, "archived_url", &d.archived_url);
            insert_opt(&mut map, "file_path", &d.file_path);
            if let Some(p) = &d.published_date {
                insert_str(&mut map, "published_date", p.raw());
            }
            insert_opt(&mut map, "source", &d.source);
            insert_list(&mut map, "tags", &d.tags);
            insert_links(&mut map, &d.links);
            insert_extras(&mut map, &d.extra);
        }
        Node::Entity(e) => {
            insert_str(&mut map, "name", &e.name);
            insert_list(&mut map, "aliases", &e.aliases);
            map.insert(
                yv("type"),
                serde_yaml_ng::to_value(e.entity_type).expect("entity type serializes"),
            );
            if let Some(b) = &e.birth_date {
                insert_str(&mut map, "birth_date", b.raw());
            }
            if let Some(d) = &e.death_date {
                insert_str(&mut map, "death_date", d.raw());
            }
            if !e.roles.is_empty() {
                let seq: Vec<Value> = e
                    .roles
                    .iter()
                    .map(|r| {
                        let mut rm = Mapping::new();
                        insert_str(&mut rm, "role", &r.role);
                        if let Some(s) = &r.start {
                            insert_str(&mut rm, "start", s.raw());
                        }
                        if let Some(end) = &r.end {
                            insert_str(&mut rm, "end", end.raw());
                        }
                        Value::Mapping(rm)
                    })
                    .collect();
                map.insert(yv("roles"), Value::Sequence(seq));
            }
            insert_list(&mut map, "tags", &e.tags);
            insert_links(&mut map, &e.links);
            insert_extras(&mut map, &e.extra);
        }
        Node::Concept(c) => {
            insert_str(&mut map, "name", &c.name);
            insert_list(&mut map, "tags", &c.tags);
            insert_links(&mut map, &c.links);
            insert_extras(&mut map, &c.extra);
        }
        Node::Claim(c) => {
            insert_str(&mut map, "statement", &c.statement);
            map.insert(
                yv("status"),
                serde_yaml_ng::to_value(c.status).expect("claim status serializes"),
            );
            insert_list(&mut map, "tags", &c.tags);
            insert_links(&mut map, &c.links);
            insert_extras(&mut map, &c.extra);
        }
    }

    let yaml = serde_yaml_ng::to_string(&map).expect("frontmatter serializes");
    format!("---\n{yaml}---\n{}", node.body())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn split_basic() {
        let (yaml, body) = split_frontmatter("---\nkind: event\n---\nBody text\n").unwrap();
        assert_eq!(yaml, "kind: event\n");
        assert_eq!(body, "Body text\n");
    }

    #[test]
    fn split_empty_body_and_eof_delimiter() {
        let (_yaml, body) = split_frontmatter("---\nkind: event\n---\n").unwrap();
        assert_eq!(body, "");
        let (yaml2, body2) = split_frontmatter("---\nkind: event\n---").unwrap();
        assert_eq!(yaml2, "kind: event\n");
        assert_eq!(body2, "");
    }

    #[test]
    fn split_rejects_missing_delimiters() {
        assert!(split_frontmatter("kind: event\n").is_none());
        assert!(split_frontmatter("---\nkind: event\n").is_none());
        assert!(split_frontmatter("").is_none());
    }

    #[test]
    fn split_body_may_contain_dashes() {
        let content = "---\nkind: event\n---\ntext\n---\nmore\n";
        let (_, body) = split_frontmatter(content).unwrap();
        assert_eq!(body, "text\n---\nmore\n");
    }

    use crate::model::{Node, Relation};
    use crate::problem::ProblemCode;

    const EVENT_OK: &str = "---\nkind: event\ntitle: \"ChatGPT launch\"\ndate: 2022-11-30\ntags: [ai]\nentities: [openai]\nlinks:\n  - to: gpt-4-release\n    relation: causes\n    confidence: likely\n---\nIt shipped.\n";

    #[test]
    fn parse_full_event() {
        let out = parse_node("chatgpt-launch", "events/chatgpt-launch.md", EVENT_OK);
        assert_eq!(out.problems, vec![]);
        let Some(Node::Event(e)) = out.node else {
            panic!("{:?}", out.node)
        };
        assert_eq!(e.id, "chatgpt-launch");
        assert_eq!(e.title, "ChatGPT launch");
        assert_eq!(
            e.date.span_start(),
            crate::edtf::days_from_epoch(2022, 11, 30)
        );
        assert_eq!(e.tags, vec!["ai"]);
        assert_eq!(e.entities, vec!["openai"]);
        assert_eq!(e.links.len(), 1);
        assert_eq!(e.links[0].relation, Relation::Causes);
        assert_eq!(e.body, "It shipped.\n");
    }

    #[test]
    fn parse_all_other_kinds() {
        let doc = "---\nkind: document\ntitle: \"Attention Is All You Need\"\nurl: https://arxiv.org/abs/1706.03762\npublished_date: 2017-06-12\nsource: arXiv\n---\n";
        let out = parse_node("aiayn-paper", "documents/aiayn-paper.md", doc);
        assert!(
            matches!(out.node, Some(Node::Document(_))),
            "{:?}",
            out.problems
        );

        let ent = "---\nkind: entity\nname: OpenAI\ntype: org\naliases: [Open AI]\n---\n";
        let out = parse_node("openai", "entities/openai.md", ent);
        let Some(Node::Entity(e)) = out.node else {
            panic!("{:?}", out.problems)
        };
        assert_eq!(e.aliases, vec!["Open AI"]);

        let con = "---\nkind: concept\nname: Scaling laws\n---\n";
        assert!(matches!(
            parse_node("scaling-laws", "concepts/scaling-laws.md", con).node,
            Some(Node::Concept(_))
        ));

        let clm =
            "---\nkind: claim\nstatement: \"Scaling drove LLM progress\"\nstatus: contested\n---\n";
        let out = parse_node("scaling-claim", "claims/scaling-claim.md", clm);
        let Some(Node::Claim(c)) = out.node else {
            panic!("{:?}", out.problems)
        };
        assert_eq!(c.status, crate::model::ClaimStatus::Contested);
    }

    #[test]
    fn range_and_ongoing_events() {
        let r = "---\nkind: event\ntitle: The Emergency\nstart_date: 1975-06-25\nend_date: 1977-03-21\n---\n";
        let out = parse_node("emergency", "events/emergency.md", r);
        let Some(Node::Event(e)) = out.node else {
            panic!()
        };
        assert_eq!(
            e.date.span_end(),
            Some(crate::edtf::days_from_epoch(1977, 3, 21))
        );

        for fragment in ["end_date: \"\"\n", ""] {
            let y =
                format!("---\nkind: event\ntitle: War\nstart_date: 2022-02-24\n{fragment}---\n");
            let out = parse_node("war", "events/war.md", &y);
            let Some(Node::Event(e)) = out.node else {
                panic!("{:?}", out.problems)
            };
            assert_eq!(e.date.span_end(), None, "for fragment {fragment:?}");
        }
    }

    #[test]
    fn problem_paths() {
        let out = parse_node("x", "events/x.md", "just text");
        assert!(out.node.is_none());
        assert_eq!(out.problems[0].code, ProblemCode::YamlParse);

        let out = parse_node("x", "events/x.md", "---\nkind: [unclosed\n---\n");
        assert_eq!(out.problems[0].code, ProblemCode::YamlParse);

        let out = parse_node("x", "events/x.md", "---\nkind: meeting\ntitle: T\n---\n");
        assert_eq!(out.problems[0].code, ProblemCode::Kind);
        assert!(out.node.is_none());

        let out = parse_node("x", "events/x.md", "---\nkind: event\ndate: 1962\n---\n");
        assert_eq!(out.problems[0].code, ProblemCode::Field);
        assert!(out.node.is_none());

        let out = parse_node(
            "x",
            "events/x.md",
            "---\nkind: event\ntitle: T\ndate: 1962\nstart_date: 1963\n---\n",
        );
        assert_eq!(out.problems[0].code, ProblemCode::DateInvariant);

        let out = parse_node("x", "events/x.md", "---\nkind: event\ntitle: T\n---\n");
        assert_eq!(out.problems[0].code, ProblemCode::DateInvariant);

        let out = parse_node(
            "x",
            "events/x.md",
            "---\nkind: event\ntitle: T\ndate: 1962-13\n---\n",
        );
        assert_eq!(out.problems[0].code, ProblemCode::Edtf);

        let out = parse_node(
            "x",
            "events/x.md",
            "---\nkind: event\ntitle: T\ndate: 1962\nlinks:\n  - to: y\n    relation: caused_by\n---\n",
        );
        assert_eq!(out.problems[0].code, ProblemCode::Field);
        let Some(Node::Event(e)) = out.node else {
            panic!()
        };
        assert!(e.links.is_empty());
    }

    #[test]
    fn serialize_round_trips_every_kind() {
        let inputs = [
            ("chatgpt-launch", "events/chatgpt-launch.md", EVENT_OK),
            (
                "aiayn",
                "documents/aiayn.md",
                "---\nkind: document\ntitle: Paper\nurl: https://example.com\nsource: arXiv\n---\nNotes.\n",
            ),
            (
                "openai",
                "entities/openai.md",
                "---\nkind: entity\nname: OpenAI\ntype: org\naliases: [Open AI]\n---\n",
            ),
            (
                "scaling",
                "concepts/scaling.md",
                "---\nkind: concept\nname: Scaling\n---\n",
            ),
            (
                "claim-x",
                "claims/claim-x.md",
                "---\nkind: claim\nstatement: S\nstatus: refuted\n---\nWhy.\n",
            ),
        ];
        for (id, path, content) in inputs {
            let n1 = parse_node(id, path, content).node.unwrap();
            let written = serialize_node(&n1);
            let n2 = parse_node(id, path, &written)
                .node
                .unwrap_or_else(|| panic!("reparse failed for {id}:\n{written}"));
            assert_eq!(n1, n2, "round-trip mismatch for {id}");
        }
    }

    #[test]
    fn serialize_preserves_body_byte_exact_and_extras() {
        let content = "---\nkind: concept\nname: X\nzeta_custom: keep\nalpha_custom: also\n---\n# Body\n\nwith — unicode and  spacing\n";
        let n = parse_node("x", "concepts/x.md", content).node.unwrap();
        let written = serialize_node(&n);
        assert!(written.ends_with("---\n# Body\n\nwith — unicode and  spacing\n"));
        let n2 = parse_node("x", "concepts/x.md", &written).node.unwrap();
        assert_eq!(n, n2);
    }

    #[test]
    fn serialize_canonical_key_order() {
        let n = parse_node("chatgpt-launch", "events/chatgpt-launch.md", EVENT_OK)
            .node
            .unwrap();
        let written = serialize_node(&n);
        let (yaml, _) = split_frontmatter(&written).unwrap();
        let map: serde_yaml_ng::Mapping = serde_yaml_ng::from_str(yaml).unwrap();
        let keys: Vec<&str> = map.iter().map(|(k, _)| k.as_str().unwrap()).collect();
        assert_eq!(
            keys,
            vec!["kind", "title", "date", "tags", "entities", "links"]
        );
    }

    #[test]
    fn serialize_ongoing_range_emits_empty_end_date() {
        let y = "---\nkind: event\ntitle: War\nstart_date: 2022-02-24\n---\n";
        let n = parse_node("war", "events/war.md", y).node.unwrap();
        let written = serialize_node(&n);
        assert!(written.contains("start_date: 2022-02-24"));
        assert!(
            written.contains("end_date: \"\"") || written.contains("end_date: ''"),
            "ongoing must serialize an explicit empty end_date:\n{written}"
        );
    }

    #[test]
    fn unknown_fields_are_preserved_in_extra() {
        let y = "---\nkind: concept\nname: X\nmy_custom: keepme\n---\n";
        let out = parse_node("x", "concepts/x.md", y);
        let Some(Node::Concept(c)) = out.node else {
            panic!("{:?}", out.problems)
        };
        assert_eq!(
            c.extra.get("my_custom").and_then(|v| v.as_str()),
            Some("keepme")
        );
        assert!(
            !c.extra.contains_key("kind"),
            "kind must not leak into extras"
        );
    }
}
