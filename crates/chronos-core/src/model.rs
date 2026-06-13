use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::edtf::Edtf;

pub type Extras = BTreeMap<String, serde_yaml_ng::Value>;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Event,
    Document,
    Entity,
    Concept,
    Claim,
}

impl Kind {
    pub fn as_str(self) -> &'static str {
        match self {
            Kind::Event => "event",
            Kind::Document => "document",
            Kind::Entity => "entity",
            Kind::Concept => "concept",
            Kind::Claim => "claim",
        }
    }

    #[allow(clippy::should_implement_trait)]
    pub fn from_str(s: &str) -> Option<Kind> {
        Some(match s {
            "event" => Kind::Event,
            "document" => Kind::Document,
            "entity" => Kind::Entity,
            "concept" => Kind::Concept,
            "claim" => Kind::Claim,
            _ => return None,
        })
    }

    pub fn dir(self) -> &'static str {
        match self {
            Kind::Event => "events",
            Kind::Document => "documents",
            Kind::Entity => "entities",
            Kind::Concept => "concepts",
            Kind::Claim => "claims",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum Relation {
    Causes,
    Influences,
    Supports,
    Contradicts,
    Mentions,
    Involves,
    PartOf,
    RespondsTo,
    Concerns,
    RelatedTo,
}

impl Relation {
    pub fn as_str(self) -> &'static str {
        match self {
            Relation::Causes => "causes",
            Relation::Influences => "influences",
            Relation::Supports => "supports",
            Relation::Contradicts => "contradicts",
            Relation::Mentions => "mentions",
            Relation::Involves => "involves",
            Relation::PartOf => "part_of",
            Relation::RespondsTo => "responds_to",
            Relation::Concerns => "concerns",
            Relation::RelatedTo => "related_to",
        }
    }

    #[allow(clippy::should_implement_trait)]
    pub fn from_str(s: &str) -> Option<Relation> {
        Some(match s {
            "causes" => Relation::Causes,
            "influences" => Relation::Influences,
            "supports" => Relation::Supports,
            "contradicts" => Relation::Contradicts,
            "mentions" => Relation::Mentions,
            "involves" => Relation::Involves,
            "part_of" => Relation::PartOf,
            "responds_to" => Relation::RespondsTo,
            "concerns" => Relation::Concerns,
            "related_to" => Relation::RelatedTo,
            _ => return None,
        })
    }

    /// Full canonical-direction check (§5.6). Needs both endpoint kinds, so
    /// it runs at index time; `allowed_from` is the file-local projection.
    pub fn allowed(self, from: Kind, to: Kind) -> bool {
        use Kind::*;
        match self {
            Relation::Causes | Relation::PartOf => from == Event && to == Event,
            Relation::Influences => matches!(from, Event | Concept) && to == Event,
            Relation::Supports | Relation::Contradicts => {
                from == Document && matches!(to, Event | Claim)
            }
            Relation::Mentions => from == Document && matches!(to, Entity | Concept),
            Relation::Involves => from == Event && to == Entity,
            Relation::RespondsTo => matches!(from, Event | Document) && to == Event,
            Relation::Concerns => from == Claim && matches!(to, Event | Entity | Concept),
            Relation::RelatedTo => true,
        }
    }

    /// From-side check usable without knowing the target's kind (SD-5.4 split:
    /// from-side validates file-locally, to-side at index time).
    pub fn allowed_from(self, from: Kind) -> bool {
        use Kind::*;
        match self {
            Relation::Causes | Relation::PartOf | Relation::Involves => from == Event,
            Relation::Influences => matches!(from, Event | Concept),
            Relation::Supports | Relation::Contradicts | Relation::Mentions => from == Document,
            Relation::RespondsTo => matches!(from, Event | Document),
            Relation::Concerns => from == Claim,
            Relation::RelatedTo => true,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "lowercase")]
pub enum Confidence {
    Established,
    Likely,
    Disputed,
    Speculative,
}

impl Confidence {
    pub fn as_str(self) -> &'static str {
        match self {
            Confidence::Established => "established",
            Confidence::Likely => "likely",
            Confidence::Disputed => "disputed",
            Confidence::Speculative => "speculative",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "lowercase")]
pub enum EntityType {
    Person,
    Org,
    Place,
    Product,
    Party,
    Institution,
}

impl EntityType {
    pub fn as_str(self) -> &'static str {
        match self {
            EntityType::Person => "person",
            EntityType::Org => "org",
            EntityType::Place => "place",
            EntityType::Product => "product",
            EntityType::Party => "party",
            EntityType::Institution => "institution",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "lowercase")]
pub enum ClaimStatus {
    Open,
    Supported,
    Contested,
    Refuted,
}

impl ClaimStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            ClaimStatus::Open => "open",
            ClaimStatus::Supported => "supported",
            ClaimStatus::Contested => "contested",
            ClaimStatus::Refuted => "refuted",
        }
    }
}

/// Typed, annotated edge (§5.6). Field order is the canonical frontmatter order.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct Link {
    pub to: String,
    pub relation: Relation,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub role: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub confidence: Option<Confidence>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub sources: Vec<String>,
    /// Extra/unknown frontmatter fields. Not exposed on the TypeScript boundary.
    #[serde(flatten)]
    #[specta(skip)]
    pub extra: Extras,
}

/// §5.1 date invariant made unrepresentable-wrong by construction.
#[derive(Debug, Clone, PartialEq, Eq, specta::Type)]
pub enum EventDate {
    Point(Edtf),
    Range { start: Edtf, end: Option<Edtf> },
}

impl EventDate {
    pub fn span_start(&self) -> i64 {
        match self {
            EventDate::Point(e) => e.span_start(),
            EventDate::Range { start, .. } => start.span_start(),
        }
    }

    /// None = ongoing (open range).
    pub fn span_end(&self) -> Option<i64> {
        match self {
            EventDate::Point(e) => Some(e.span_end()),
            EventDate::Range { end, .. } => end.as_ref().map(|e| e.span_end()),
        }
    }
}

#[derive(Debug, Clone, PartialEq, specta::Type)]
pub struct Event {
    pub id: String,
    pub title: String,
    pub date: EventDate,
    pub tags: Vec<String>,
    pub entities: Vec<String>,
    pub concepts: Vec<String>,
    pub links: Vec<Link>,
    pub body: String,
    #[specta(skip)]
    pub extra: Extras,
}

#[derive(Debug, Clone, PartialEq, specta::Type)]
pub struct Document {
    pub id: String,
    pub title: String,
    pub url: Option<String>,
    pub archived_url: Option<String>,
    pub file_path: Option<String>,
    pub published_date: Option<Edtf>,
    pub source: Option<String>,
    pub tags: Vec<String>,
    pub links: Vec<Link>,
    pub body: String,
    #[specta(skip)]
    pub extra: Extras,
}

#[derive(Debug, Clone, PartialEq, specta::Type)]
pub struct Entity {
    pub id: String,
    pub name: String,
    pub aliases: Vec<String>,
    pub entity_type: EntityType,
    pub tags: Vec<String>,
    pub links: Vec<Link>,
    pub body: String,
    #[specta(skip)]
    pub extra: Extras,
}

#[derive(Debug, Clone, PartialEq, specta::Type)]
pub struct Concept {
    pub id: String,
    pub name: String,
    pub tags: Vec<String>,
    pub links: Vec<Link>,
    pub body: String,
    #[specta(skip)]
    pub extra: Extras,
}

#[derive(Debug, Clone, PartialEq, specta::Type)]
pub struct Claim {
    pub id: String,
    pub statement: String,
    pub status: ClaimStatus,
    pub tags: Vec<String>,
    pub links: Vec<Link>,
    pub body: String,
    #[specta(skip)]
    pub extra: Extras,
}

#[derive(Debug, Clone, PartialEq, specta::Type)]
pub enum Node {
    Event(Event),
    Document(Document),
    Entity(Entity),
    Concept(Concept),
    Claim(Claim),
}

impl Node {
    pub fn kind(&self) -> Kind {
        match self {
            Node::Event(_) => Kind::Event,
            Node::Document(_) => Kind::Document,
            Node::Entity(_) => Kind::Entity,
            Node::Concept(_) => Kind::Concept,
            Node::Claim(_) => Kind::Claim,
        }
    }

    pub fn id(&self) -> &str {
        match self {
            Node::Event(n) => &n.id,
            Node::Document(n) => &n.id,
            Node::Entity(n) => &n.id,
            Node::Concept(n) => &n.id,
            Node::Claim(n) => &n.id,
        }
    }

    /// Display title: `title` | `name` | `statement` per kind (SD-6.2).
    pub fn title(&self) -> &str {
        match self {
            Node::Event(n) => &n.title,
            Node::Document(n) => &n.title,
            Node::Entity(n) => &n.name,
            Node::Concept(n) => &n.name,
            Node::Claim(n) => &n.statement,
        }
    }

    pub fn links(&self) -> &[Link] {
        match self {
            Node::Event(n) => &n.links,
            Node::Document(n) => &n.links,
            Node::Entity(n) => &n.links,
            Node::Concept(n) => &n.links,
            Node::Claim(n) => &n.links,
        }
    }

    pub fn body(&self) -> &str {
        match self {
            Node::Event(n) => &n.body,
            Node::Document(n) => &n.body,
            Node::Entity(n) => &n.body,
            Node::Concept(n) => &n.body,
            Node::Claim(n) => &n.body,
        }
    }

    pub fn tags(&self) -> &[String] {
        match self {
            Node::Event(n) => &n.tags,
            Node::Document(n) => &n.tags,
            Node::Entity(n) => &n.tags,
            Node::Concept(n) => &n.tags,
            Node::Claim(n) => &n.tags,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::edtf::Edtf;

    #[test]
    fn canonical_direction_table() {
        use Kind::*;
        use Relation::*;
        let allowed = [
            (Causes, Event, Event),
            (Influences, Event, Event),
            (Influences, Concept, Event),
            (Supports, Document, Event),
            (Supports, Document, Claim),
            (Contradicts, Document, Event),
            (Contradicts, Document, Claim),
            (Mentions, Document, Entity),
            (Mentions, Document, Concept),
            (Involves, Event, Entity),
            (PartOf, Event, Event),
            (RespondsTo, Event, Event),
            (RespondsTo, Document, Event),
            (Concerns, Claim, Event),
            (Concerns, Claim, Entity),
            (Concerns, Claim, Concept),
            (RelatedTo, Entity, Document),
        ];
        for (r, f, t) in allowed {
            assert!(r.allowed(f, t), "{r:?} {f:?}->{t:?} should be allowed");
        }
        let denied = [
            (Causes, Document, Event),
            (Causes, Event, Entity),
            (Supports, Event, Claim),
            (Mentions, Document, Event),
            (Involves, Entity, Event),
            (Concerns, Event, Claim),
        ];
        for (r, f, t) in denied {
            assert!(!r.allowed(f, t), "{r:?} {f:?}->{t:?} should be denied");
        }
    }

    #[test]
    fn allowed_from_is_the_from_side_projection() {
        use Kind::*;
        use Relation::*;
        assert!(Causes.allowed_from(Event));
        assert!(!Causes.allowed_from(Document));
        assert!(Supports.allowed_from(Document));
        assert!(!Supports.allowed_from(Claim));
        assert!(Concerns.allowed_from(Claim));
        assert!(RelatedTo.allowed_from(Concept));
    }

    #[test]
    fn relation_string_round_trip() {
        for (r, s) in [
            (Relation::Causes, "causes"),
            (Relation::PartOf, "part_of"),
            (Relation::RespondsTo, "responds_to"),
            (Relation::RelatedTo, "related_to"),
        ] {
            assert_eq!(r.as_str(), s);
            assert_eq!(Relation::from_str(s), Some(r));
        }
        assert_eq!(Relation::from_str("caused_by"), None);
    }

    #[test]
    fn event_date_spans() {
        let p = EventDate::Point(Edtf::parse("1962").unwrap());
        assert_eq!(p.span_start(), -2_922);
        assert_eq!(p.span_end(), Some(-2_558));

        let r = EventDate::Range {
            start: Edtf::parse("1975-06-25").unwrap(),
            end: Some(Edtf::parse("1977-03-21").unwrap()),
        };
        assert_eq!(r.span_start(), 2_001);
        assert_eq!(r.span_end(), Some(2_636));

        let ongoing = EventDate::Range {
            start: Edtf::parse("2022-02-24").unwrap(),
            end: None,
        };
        assert_eq!(ongoing.span_start(), 19_047);
        assert_eq!(ongoing.span_end(), None);
    }

    #[test]
    fn node_accessors() {
        let n = Node::Concept(Concept {
            id: "transformer-architecture".into(),
            name: "Transformer architecture".into(),
            tags: vec!["ai".into()],
            links: vec![],
            body: "x".into(),
            extra: Default::default(),
        });
        assert_eq!(n.kind(), Kind::Concept);
        assert_eq!(n.id(), "transformer-architecture");
        assert_eq!(n.title(), "Transformer architecture");
    }

    #[test]
    fn node_tags_accessor() {
        let n = Node::Concept(Concept {
            id: "x".into(),
            name: "X".into(),
            tags: vec!["ai".into(), "history".into()],
            links: vec![],
            body: String::new(),
            extra: Default::default(),
        });
        assert_eq!(n.tags(), &["ai".to_string(), "history".to_string()]);
    }

    #[test]
    fn enum_wire_strings() {
        assert_eq!(Confidence::Established.as_str(), "established");
        assert_eq!(Confidence::Speculative.as_str(), "speculative");
        assert_eq!(EntityType::Org.as_str(), "org");
        assert_eq!(EntityType::Institution.as_str(), "institution");
        assert_eq!(ClaimStatus::Contested.as_str(), "contested");
        assert_eq!(ClaimStatus::Open.as_str(), "open");
    }
}
