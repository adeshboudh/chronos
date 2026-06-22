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

    /// Every relation variant, for callers that need to enumerate the set
    /// (e.g. computing the valid relations for a node-kind pair).
    pub const ALL: [Relation; 10] = [
        Relation::Causes,
        Relation::Influences,
        Relation::Supports,
        Relation::Contradicts,
        Relation::Mentions,
        Relation::Involves,
        Relation::PartOf,
        Relation::RespondsTo,
        Relation::Concerns,
        Relation::RelatedTo,
    ];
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

// Serde impl for the Tauri command boundary (JSON). This shape does NOT match
// the vault frontmatter format; use `serialize_node` / `frontmatter.rs` for files.
impl Serialize for EventDate {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeMap;
        match self {
            EventDate::Point(e) => {
                let mut m = s.serialize_map(Some(1))?;
                m.serialize_entry("date", e.raw())?;
                m.end()
            }
            EventDate::Range { start, end } => {
                let count = if end.is_some() { 2 } else { 1 };
                let mut m = s.serialize_map(Some(count + 1))?;
                m.serialize_entry("start_date", start.raw())?;
                if let Some(e) = end {
                    m.serialize_entry("end_date", e.raw())?;
                }
                m.end()
            }
        }
    }
}

impl<'de> Deserialize<'de> for EventDate {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        use serde::de::{self, MapAccess, Visitor};
        use std::fmt;

        struct EventDateVisitor;

        impl<'de> Visitor<'de> for EventDateVisitor {
            type Value = EventDate;

            fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
                write!(f, "an object with 'date' or 'start_date'")
            }

            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                let mut date: Option<String> = None;
                let mut start_date: Option<String> = None;
                let mut end_date: Option<String> = None;

                while let Some(key) = map.next_key::<String>()? {
                    match key.as_str() {
                        // YAML frontmatter keys (file parsing)
                        "date" => date = Some(map.next_value()?),
                        "start_date" => start_date = Some(map.next_value()?),
                        "end_date" => end_date = Some(map.next_value()?),
                        // Specta-generated tagged-union keys (Tauri IPC / frontend)
                        "Point" => date = Some(map.next_value()?),
                        "Range" => {
                            #[derive(serde::Deserialize)]
                            struct RangeBody { start: String, end: Option<String> }
                            let body: RangeBody = map.next_value()?;
                            start_date = Some(body.start);
                            end_date = body.end;
                        }
                        _ => { let _: serde::de::IgnoredAny = map.next_value()?; }
                    }
                }

                let parse = |s: &str| -> Result<Edtf, A::Error> {
                    Edtf::parse(s).map_err(de::Error::custom)
                };

                match (date, start_date) {
                    (Some(d), None) => Ok(EventDate::Point(parse(&d)?)),
                    (None, Some(s)) => {
                        let start = parse(&s)?;
                        let end = end_date.as_deref()
                            .filter(|e| !e.trim().is_empty())
                            .map(parse)
                            .transpose()?;
                        Ok(EventDate::Range { start, end })
                    }
                    (Some(_), Some(_)) => Err(de::Error::custom(
                        "event has both 'date' and 'start_date'",
                    )),
                    (None, None) => Err(de::Error::custom(
                        "event has neither 'date' nor 'start_date'",
                    )),
                }
            }
        }

        d.deserialize_map(EventDateVisitor)
    }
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
    pub concepts: Vec<String>,
    pub links: Vec<Link>,
    pub body: String,
    /// User-chosen override for the kind's default span/chip color (CSS color
    /// string). Unset = fall back to the kind's color token. No validation —
    /// a bad value just fails to render as a color in the browser.
    pub color: Option<String>,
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
    pub color: Option<String>,
    #[specta(skip)]
    pub extra: Extras,
}

#[derive(Debug, Clone, PartialEq, specta::Type)]
pub struct Entity {
    pub id: String,
    pub name: String,
    pub aliases: Vec<String>,
    pub entity_type: EntityType,
    pub birth_date: Option<Edtf>,
    pub death_date: Option<Edtf>,
    pub tags: Vec<String>,
    pub links: Vec<Link>,
    pub body: String,
    pub color: Option<String>,
    #[specta(skip)]
    pub extra: Extras,
}

#[derive(Debug, Clone, PartialEq, specta::Type)]
pub struct Concept {
    pub id: String,
    pub name: String,
    pub date: Option<Edtf>,
    pub end_date: Option<Edtf>,
    pub tags: Vec<String>,
    pub links: Vec<Link>,
    pub body: String,
    pub color: Option<String>,
    #[specta(skip)]
    pub extra: Extras,
}

#[derive(Debug, Clone, PartialEq, specta::Type)]
pub struct Claim {
    pub id: String,
    pub statement: String,
    pub status: ClaimStatus,
    pub date: Option<Edtf>,
    pub tags: Vec<String>,
    pub links: Vec<Link>,
    pub body: String,
    pub color: Option<String>,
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

    /// Mutable access to this node's outbound links (drag-to-connect write path).
    pub fn links_mut(&mut self) -> &mut Vec<Link> {
        match self {
            Node::Event(n) => &mut n.links,
            Node::Document(n) => &mut n.links,
            Node::Entity(n) => &mut n.links,
            Node::Concept(n) => &mut n.links,
            Node::Claim(n) => &mut n.links,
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

    pub fn color(&self) -> Option<&str> {
        match self {
            Node::Event(n) => n.color.as_deref(),
            Node::Document(n) => n.color.as_deref(),
            Node::Entity(n) => n.color.as_deref(),
            Node::Concept(n) => n.color.as_deref(),
            Node::Claim(n) => n.color.as_deref(),
        }
    }

    /// Set the node's id (filename stem). Used by the rename refactor (SD-5.6).
    pub fn set_id(&mut self, id: Slug) {
        match self {
            Node::Event(n) => n.id = id,
            Node::Document(n) => n.id = id,
            Node::Entity(n) => n.id = id,
            Node::Concept(n) => n.id = id,
            Node::Claim(n) => n.id = id,
        }
    }

    /// Rewrite every reference to `old` id → `new` across this node's links
    /// (`to` targets and `sources`) and, for events, the `concepts[]` field
    /// (entity refs are `involves` links, already covered by `to`). Returns the
    /// number of individual references rewritten. Drives the rename refactor
    /// (SD-5.6): one referrer file at a time, under the write mutex.
    pub fn rewrite_ref(&mut self, old: &str, new: &str) -> usize {
        let mut n = 0;
        let links = match self {
            Node::Event(x) => &mut x.links,
            Node::Document(x) => &mut x.links,
            Node::Entity(x) => &mut x.links,
            Node::Concept(x) => &mut x.links,
            Node::Claim(x) => &mut x.links,
        };
        for link in links.iter_mut() {
            if link.to == old {
                link.to = new.to_string();
                n += 1;
            }
            for s in link.sources.iter_mut() {
                if s == old {
                    *s = new.to_string();
                    n += 1;
                }
            }
        }
        if let Node::Event(e) = self {
            for c in e.concepts.iter_mut() {
                if c == old {
                    *c = new.to_string();
                    n += 1;
                }
            }
        }
        n
    }
}

pub type Slug = String;

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct DraftEvent {
    pub id: Option<Slug>,
    pub title: String,
    pub date: EventDate,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub concepts: Vec<Slug>,
    #[serde(default)]
    pub links: Vec<Link>,
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub color: Option<String>,
    #[serde(flatten)]
    #[specta(skip)]
    pub extra: Extras,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct DraftDocument {
    pub id: Option<Slug>,
    pub title: String,
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub archived_url: Option<String>,
    #[serde(default)]
    pub file_path: Option<String>,
    #[serde(default)]
    pub published_date: Option<Edtf>,
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub links: Vec<Link>,
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub color: Option<String>,
    #[serde(flatten)]
    #[specta(skip)]
    pub extra: Extras,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct DraftEntity {
    pub id: Option<Slug>,
    pub name: String,
    #[serde(default)]
    pub aliases: Vec<String>,
    /// Defaults to `EntityType::Person` in `into_node()` when `None`, because
    /// `Entity::entity_type` is required (non-`Option`).
    pub entity_type: Option<EntityType>,
    pub birth_date: Option<String>,
    pub death_date: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub links: Vec<Link>,
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub color: Option<String>,
    #[serde(flatten)]
    #[specta(skip)]
    pub extra: Extras,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct DraftConcept {
    pub id: Option<Slug>,
    pub name: String,
    pub date: Option<String>,
    pub end_date: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub links: Vec<Link>,
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub color: Option<String>,
    #[serde(flatten)]
    #[specta(skip)]
    pub extra: Extras,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct DraftClaim {
    pub id: Option<Slug>,
    pub statement: String,
    /// Defaults to `ClaimStatus::Open` in `into_node()` when `None`, because
    /// `Claim::status` is required (non-`Option`).
    pub status: Option<ClaimStatus>,
    pub date: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub links: Vec<Link>,
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub color: Option<String>,
    #[serde(flatten)]
    #[specta(skip)]
    pub extra: Extras,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Draft {
    Event(DraftEvent),
    Document(DraftDocument),
    Entity(DraftEntity),
    Concept(DraftConcept),
    Claim(DraftClaim),
}

impl Draft {
    pub fn kind(&self) -> Kind {
        match self {
            Draft::Event(_) => Kind::Event,
            Draft::Document(_) => Kind::Document,
            Draft::Entity(_) => Kind::Entity,
            Draft::Concept(_) => Kind::Concept,
            Draft::Claim(_) => Kind::Claim,
        }
    }

    pub fn existing_id(&self) -> Option<&str> {
        match self {
            Draft::Event(d) => d.id.as_deref(),
            Draft::Document(d) => d.id.as_deref(),
            Draft::Entity(d) => d.id.as_deref(),
            Draft::Concept(d) => d.id.as_deref(),
            Draft::Claim(d) => d.id.as_deref(),
        }
    }

    /// Returns the human-readable string to slugify when no `id` is set.
    /// Event/Document → `title`; Entity/Concept → `name`; Claim → `statement`.
    pub fn slug_source(&self) -> &str {
        match self {
            Draft::Event(d) => &d.title,
            Draft::Document(d) => &d.title,
            Draft::Entity(d) => &d.name,
            Draft::Concept(d) => &d.name,
            Draft::Claim(d) => &d.statement,
        }
    }

    /// Consume the Draft and produce a fully-formed `Node` with the given `id`.
    pub fn into_node(self, id: Slug) -> Node {
        match self {
            Draft::Event(d) => Node::Event(Event {
                id,
                title: d.title,
                date: d.date,
                tags: d.tags,
                concepts: d.concepts,
                links: d.links,
                body: d.body,
                color: d.color,
                extra: d.extra,
            }),
            Draft::Document(d) => Node::Document(Document {
                id,
                title: d.title,
                url: d.url,
                archived_url: d.archived_url,
                file_path: d.file_path,
                published_date: d.published_date,
                source: d.source,
                tags: d.tags,
                links: d.links,
                body: d.body,
                color: d.color,
                extra: d.extra,
            }),
            Draft::Entity(d) => Node::Entity(Entity {
                id,
                name: d.name,
                aliases: d.aliases,
                entity_type: d.entity_type.unwrap_or(EntityType::Person),
                birth_date: d.birth_date.as_deref().and_then(|s| Edtf::parse(s).ok()),
                death_date: d.death_date.as_deref().and_then(|s| Edtf::parse(s).ok()),
                tags: d.tags,
                links: d.links,
                body: d.body,
                color: d.color,
                extra: d.extra,
            }),
            Draft::Concept(d) => Node::Concept(Concept {
                id,
                name: d.name,
                date: d.date.as_deref().and_then(|s| Edtf::parse(s).ok()),
                end_date: d.end_date.as_deref().and_then(|s| Edtf::parse(s).ok()),
                tags: d.tags,
                links: d.links,
                body: d.body,
                color: d.color,
                extra: d.extra,
            }),
            Draft::Claim(d) => Node::Claim(Claim {
                id,
                statement: d.statement,
                status: d.status.unwrap_or(ClaimStatus::Open),
                date: d.date.as_deref().and_then(|s| Edtf::parse(s).ok()),
                tags: d.tags,
                links: d.links,
                body: d.body,
                color: d.color,
                extra: d.extra,
            }),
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
    fn event_date_deserializes_ipc_tagged_union() {
        // { "Point": "1962" } — format sent by the frontend (specta-generated types)
        let point: EventDate = serde_json::from_str(r#"{"Point":"1962"}"#).unwrap();
        assert!(matches!(point, EventDate::Point(_)));

        // { "Range": { "start": "1939", "end": "1945" } }
        let range: EventDate =
            serde_json::from_str(r#"{"Range":{"start":"1939","end":"1945"}}"#).unwrap();
        assert!(matches!(range, EventDate::Range { end: Some(_), .. }));

        // { "Range": { "start": "2022-02-24", "end": null } } — ongoing
        let ongoing: EventDate =
            serde_json::from_str(r#"{"Range":{"start":"2022-02-24","end":null}}"#).unwrap();
        assert!(matches!(ongoing, EventDate::Range { end: None, .. }));

        // YAML-style keys still work
        let yaml_point: EventDate = serde_json::from_str(r#"{"date":"1962"}"#).unwrap();
        assert!(matches!(yaml_point, EventDate::Point(_)));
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
        let n = Node::Concept(Concept { date: None, end_date: None,
            id: "transformer-architecture".into(),
            name: "Transformer architecture".into(),
            tags: vec!["ai".into()],
            links: vec![],
            body: "x".into(),
            color: None,
            extra: Default::default(),
        });
        assert_eq!(n.kind(), Kind::Concept);
        assert_eq!(n.id(), "transformer-architecture");
        assert_eq!(n.title(), "Transformer architecture");
    }

    #[test]
    fn node_tags_accessor() {
        let n = Node::Concept(Concept { date: None, end_date: None,
            id: "x".into(),
            name: "X".into(),
            tags: vec!["ai".into(), "history".into()],
            links: vec![],
            body: String::new(),
            color: None,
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

    #[test]
    fn draft_event_into_node_assigns_id_and_preserves_fields() {
        let d = Draft::Event(DraftEvent {
            id: None,
            title: "Fall of Rome".into(),
            date: EventDate::Point(Edtf::parse("0476").unwrap()),
            tags: vec!["antiquity".into()],
            concepts: vec![],
            links: vec![],
            body: "body text".into(),
            color: None,
            extra: Default::default(),
        });
        assert_eq!(d.kind(), Kind::Event);
        let node = d.into_node("fall-of-rome".to_string());
        assert_eq!(node.id(), "fall-of-rome");
        assert_eq!(node.title(), "Fall of Rome");
        assert_eq!(node.body(), "body text");
        assert_eq!(node.kind(), Kind::Event);
    }

    #[test]
    fn draft_existing_id_preserved() {
        let d = Draft::Event(DraftEvent {
            id: Some("existing-id".into()),
            title: "T".into(),
            date: EventDate::Point(Edtf::parse("2000").unwrap()),
            tags: vec![],
            concepts: vec![],
            links: vec![],
            body: String::new(),
            color: None,
            extra: Default::default(),
        });
        assert_eq!(d.existing_id(), Some("existing-id"));
        assert_eq!(d.slug_source(), "T");
    }

    #[test]
    fn draft_slug_source_uses_name_for_entity() {
        let d = Draft::Entity(DraftEntity {
            id: None,
            name: "Julius Caesar".into(),
            entity_type: None,
            aliases: vec![],
            birth_date: None,
            death_date: None,
            tags: vec![],
            links: vec![],
            body: String::new(),
            color: None,
            extra: Default::default(),
        });
        assert_eq!(d.slug_source(), "Julius Caesar");
    }

    #[test]
    fn rewrite_ref_rewrites_links_sources_and_concepts() {
        let mut node = Node::Event(Event {
            id: "war".into(),
            title: "War".into(),
            date: EventDate::Point(Edtf::parse("1971").unwrap()),
            tags: vec![],
            concepts: vec!["old".into(), "keep".into()],
            links: vec![
                Link {
                    to: "old".into(),
                    relation: Relation::Involves,
                    role: None,
                    confidence: None,
                    note: None,
                    sources: vec!["old".into(), "doc".into()],
                    extra: Default::default(),
                },
                Link {
                    to: "other".into(),
                    relation: Relation::Causes,
                    role: None,
                    confidence: None,
                    note: None,
                    sources: vec![],
                    extra: Default::default(),
                },
            ],
            body: "b".into(),
            color: None,
            extra: Default::default(),
        });
        // link.to (1) + link.sources (1) + concepts (1) = 3
        assert_eq!(node.rewrite_ref("old", "new"), 3);
        let Node::Event(e) = &node else { panic!() };
        assert_eq!(e.links[0].to, "new");
        assert_eq!(e.links[0].sources, vec!["new".to_string(), "doc".to_string()]);
        assert_eq!(e.links[1].to, "other");
        assert_eq!(e.concepts, vec!["new".to_string(), "keep".to_string()]);
    }

    #[test]
    fn rewrite_ref_no_match_returns_zero() {
        let mut node = Node::Concept(Concept {
            id: "x".into(),
            name: "X".into(),
            date: None,
            end_date: None,
            tags: vec![],
            links: vec![],
            body: String::new(),
            color: None,
            extra: Default::default(),
        });
        assert_eq!(node.rewrite_ref("old", "new"), 0);
    }

    #[test]
    fn set_id_changes_stem() {
        let mut node = Node::Concept(Concept {
            id: "old".into(),
            name: "X".into(),
            date: None,
            end_date: None,
            tags: vec![],
            links: vec![],
            body: String::new(),
            color: None,
            extra: Default::default(),
        });
        node.set_id("new".into());
        assert_eq!(node.id(), "new");
    }

    #[test]
    fn draft_slug_source_uses_statement_for_claim() {
        let d = Draft::Claim(DraftClaim { date: None,
            id: None,
            statement: "Rome fell due to overextension".into(),
            status: None,
            tags: vec![],
            links: vec![],
            body: String::new(),
            color: None,
            extra: Default::default(),
        });
        assert_eq!(d.slug_source(), "Rome fell due to overextension");
    }

    #[test]
    fn node_links_mut_allows_push() {
        let mut node = Node::Event(Event {
            id: "a".into(),
            title: "A".into(),
            date: crate::model::EventDate::Point(Edtf::parse("1960").unwrap()),
            tags: vec![],
            concepts: vec![],
            links: vec![],
            body: String::new(),
            color: None,
            extra: Default::default(),
        });
        node.links_mut().push(Link {
            to: "b".into(),
            relation: Relation::Causes,
            role: None,
            confidence: None,
            note: None,
            sources: vec![],
            extra: Default::default(),
        });
        assert_eq!(node.links().len(), 1);
        assert_eq!(node.links()[0].to, "b");
    }

    #[test]
    fn relation_all_lists_every_variant() {
        use Relation::*;
        assert_eq!(Relation::ALL.len(), 10);
        for r in [Causes, Influences, Supports, Contradicts, Mentions, Involves, PartOf, RespondsTo, Concerns, RelatedTo] {
            assert!(Relation::ALL.contains(&r), "{:?} missing from ALL", r);
        }
    }
}
