//! Pure generation of a synthetic vault. Builds `chronos_core::Node` values;
//! the caller serializes + writes them.

use crate::rng::Rng;
use chronos_core::model::{Concept, Entity, EntityType, Event, EventDate, Node};

/// Format a year as a 4-digit-body EDTF year string.
/// Negative years become "-NNNN" (4 digits after the sign), which is what
/// `Edtf::parse` requires (it splits on '-' and checks `parts[0].len() == 4`).
fn fmt_year(year: i64) -> String {
    if year < 0 {
        format!("-{:04}", -year)
    } else {
        format!("{:04}", year)
    }
}

/// Default span used by the binary unless overridden.
pub const YEAR_LO: i64 = -3000;
pub const YEAR_HI: i64 = 2026;

/// Generate one raw EDTF string using the default span (BCE enabled).
pub fn gen_date_raw(r: &mut Rng) -> String {
    gen_date_raw_in(r, YEAR_LO, YEAR_HI, true)
}

/// Generate one raw EDTF string within `[lo, hi]` years.
/// When `bce` is false, the low bound is clamped to year 1.
pub fn gen_date_raw_in(r: &mut Rng, lo: i64, hi: i64, bce: bool) -> String {
    let lo = if bce { lo } else { lo.max(1) };
    let year = r.range_i64(lo, hi);
    // Weighted form selection: day-precision dominates, fuzzy forms are the tail.
    // EDTF parser requires exactly 4 digits after a leading '-', so we must
    // format negative years as e.g. "-0840" not "-840".
    let yf = fmt_year(year);
    match r.below(100) {
        0..=49 => format!("{yf}-{:02}-{:02}", r.range_i64(1, 12), r.range_i64(1, 28)),
        50..=64 => format!("{yf}-{:02}", r.range_i64(1, 12)),
        65..=79 => yf,
        80..=86 => {
            // Decade: parser requires exactly 3 digits then 'X' = 4 chars total, e.g. "194X".
            // Only emit for years 100..=9999 to guarantee exactly 3-digit decade prefix.
            if (100..=9999).contains(&year) {
                format!("{:03}X", year / 10)
            } else {
                yf // fallback to plain year for BCE or out-of-range
            }
        }
        87..=90 => {
            // Century: parser requires exactly 2 digits then "XX" = 4 chars total, e.g. "19XX".
            // Only emit for years 100..=9999 to guarantee exactly 2-digit century prefix.
            if (100..=9999).contains(&year) {
                format!("{:02}XX", year / 100)
            } else {
                yf // fallback for BCE or out-of-range
            }
        }
        91..=94 => format!("{yf}~"), // circa (Edtf::parse uses suffix '~')
        95..=98 => {
            // closed range of 1..=10 years
            let end = (year + r.range_i64(1, 10)).min(hi);
            format!("{}/{}", yf, fmt_year(end))
        }
        _ => format!("{yf}/.."), // open / ongoing range
    }
}

pub struct GenConfig {
    pub events: usize,
    pub bce: bool,
    pub seed: u64,
}

/// The full set of files to write, plus deliberately-broken raw files.
pub struct GenPlan {
    pub nodes: Vec<Node>,
    /// (relative path under vault root, raw file contents) — added in Task 6.
    pub problem_files: Vec<(String, String)>,
}

const ENTITY_POOL: usize = 40;
const CONCEPT_POOL: usize = 20;

fn entity_id(i: usize) -> String {
    format!("entity-{i:03}")
}
fn concept_id(i: usize) -> String {
    format!("concept-{i:03}")
}
fn event_id(i: usize) -> String {
    format!("event-{i:04}")
}

fn parse_event_date(raw: &str) -> EventDate {
    if let Some((a, b)) = raw.split_once('/') {
        let start = chronos_core::Edtf::parse(a).expect("generated start parses");
        let end = if b == ".." {
            None
        } else {
            Some(chronos_core::Edtf::parse(b).expect("generated end parses"))
        };
        EventDate::Range { start, end }
    } else {
        EventDate::Point(chronos_core::Edtf::parse(raw).expect("generated point parses"))
    }
}

pub fn generate(cfg: &GenConfig) -> GenPlan {
    let mut r = Rng::new(cfg.seed);
    let mut nodes: Vec<Node> = Vec::new();

    // Entity pool.
    let types = [
        EntityType::Person,
        EntityType::Org,
        EntityType::Place,
        EntityType::Product,
        EntityType::Party,
        EntityType::Institution,
    ];
    let year_lo = if cfg.bce { YEAR_LO } else { 1 };
    for i in 0..ENTITY_POOL {
        let entity_type = types[r.pick(types.len())];
        // Give every entity a birth/death span so lifespans render on the timeline.
        let birth = r.range_i64(year_lo, YEAR_HI - 100);
        let death = birth + r.range_i64(35, 90);
        nodes.push(Node::Entity(Entity {
            id: entity_id(i),
            name: format!("Entity {i:03}"),
            aliases: vec![],
            entity_type,
            birth_date: Some(chronos_core::Edtf::parse(&fmt_year(birth)).expect("birth parses")),
            death_date: Some(chronos_core::Edtf::parse(&fmt_year(death)).expect("death parses")),
            tags: vec![],
            links: vec![],
            body: format!("Synthetic entity {i}.\n"),
            color: None,
            extra: Default::default(),
        }));
    }

    // Concept pool — dated eras (some open-ended) so they render as era bands.
    for i in 0..CONCEPT_POOL {
        let start = r.range_i64(year_lo, YEAR_HI - 50);
        let open = r.chance(25);
        let end = start + r.range_i64(50, 600);
        nodes.push(Node::Concept(Concept {
            date: Some(chronos_core::Edtf::parse(&fmt_year(start)).expect("concept start parses")),
            end_date: if open {
                None
            } else {
                Some(chronos_core::Edtf::parse(&fmt_year(end.min(YEAR_HI))).expect("concept end parses"))
            },
            id: concept_id(i),
            name: format!("Concept {i:03}"),
            tags: vec![],
            links: vec![],
            body: format!("Synthetic concept {i}.\n"),
            color: None,
            extra: Default::default(),
        }));
    }

    // Events — accumulate separately so link webs (Task 5) can post-process.
    let tag_pool = ["ancient", "modern", "war", "science", "politics", "art"];
    let mut events: Vec<Event> = Vec::new();
    for i in 0..cfg.events {
        let raw = gen_date_raw_in(&mut r, YEAR_LO, YEAR_HI, cfg.bce);
        let date = parse_event_date(&raw);
        let mut tags = vec![tag_pool[r.pick(tag_pool.len())].to_string()];
        if r.chance(20) {
            tags.push(tag_pool[r.pick(tag_pool.len())].to_string());
        }
        let concepts = if r.chance(30) {
            vec![concept_id(r.pick(CONCEPT_POOL))]
        } else {
            vec![]
        };
        events.push(Event {
            id: event_id(i),
            title: format!("Event {i:04}"),
            date,
            tags,
            concepts,
            links: vec![], // populated in Task 5
            body: format!("Synthetic event {i} for the M1 spike.\n"),
            color: None,
            extra: Default::default(),
        });
    }

    // ── link webs ────────────────────────────────────────────────────────────
    // Build edges only after all event ids exist, so targets resolve.
    use chronos_core::model::{Link, Relation};

    for (i, event) in events.iter_mut().enumerate() {
        let mut links: Vec<Link> = Vec::new();
        // causes: chain to an earlier event ~30% of the time.
        if i > 0 && r.chance(30) {
            let target = r.pick(i); // strictly earlier → no self-link, acyclic-ish
            links.push(Link {
                to: event_id(target),
                relation: Relation::Causes,
                role: None,
                confidence: None,
                note: None,
                sources: vec![],
                extra: Default::default(),
            });
        }
        // part_of: ~15% nest under an earlier event.
        if i > 0 && r.chance(15) {
            let parent = r.pick(i);
            links.push(Link {
                to: event_id(parent),
                relation: Relation::PartOf,
                role: None,
                confidence: None,
                note: None,
                sources: vec![],
                extra: Default::default(),
            });
        }
        // involves: loose entity association ~60% (was the standalone entities[] field).
        if r.chance(60) {
            links.push(Link {
                to: entity_id(r.pick(ENTITY_POOL)),
                relation: Relation::Involves,
                role: None,
                confidence: None,
                note: None,
                sources: vec![],
                extra: Default::default(),
            });
        }
        // involves: a second, independent edge ~25% of the time.
        if r.chance(25) {
            links.push(Link {
                to: entity_id(r.pick(ENTITY_POOL)),
                relation: Relation::Involves,
                role: None,
                confidence: None,
                note: None,
                sources: vec![],
                extra: Default::default(),
            });
        }
        event.links = links;
    }

    // Push events into nodes.
    for e in events {
        nodes.push(Node::Event(e));
    }

    let problem_files = vec![
        // Malformed frontmatter: unclosed delimiters.
        (
            "events/broken-frontmatter.md".to_string(),
            "---\nkind: event\ntitle: Broken\ndate: 1999\n# missing closing fence\nBody.\n"
                .to_string(),
        ),
        // Dangling link: target id does not exist anywhere in the vault.
        (
            "events/dangling-link.md".to_string(),
            "---\nkind: event\ntitle: Dangling\ndate: 1990\nlinks:\n  - to: does-not-exist\n    relation: causes\n---\nReferences a missing node.\n"
                .to_string(),
        ),
        // Date invariant violation: both date and start_date.
        (
            "events/both-dates.md".to_string(),
            "---\nkind: event\ntitle: BothDates\ndate: 1980\nstart_date: 1979\n---\nViolates the point-XOR-range invariant.\n"
                .to_string(),
        ),
    ];

    GenPlan {
        nodes,
        problem_files,
    }
}

#[cfg(test)]
mod plan_tests {
    use super::*;
    use chronos_core::model::Node;

    #[test]
    fn generate_is_deterministic_and_sized() {
        let a = generate(&GenConfig {
            events: 200,
            bce: true,
            seed: 5,
        });
        let b = generate(&GenConfig {
            events: 200,
            bce: true,
            seed: 5,
        });
        // Same seed → identical ids in identical order.
        let ids_a: Vec<&str> = a.nodes.iter().map(|n| n.id()).collect();
        let ids_b: Vec<&str> = b.nodes.iter().map(|n| n.id()).collect();
        assert_eq!(ids_a, ids_b);

        let events = a
            .nodes
            .iter()
            .filter(|n| matches!(n, Node::Event(_)))
            .count();
        assert_eq!(events, 200);
        // Entities + concepts pools exist so events have something to reference.
        assert!(a.nodes.iter().any(|n| matches!(n, Node::Entity(_))));
        assert!(a.nodes.iter().any(|n| matches!(n, Node::Concept(_))));
    }

    #[test]
    fn events_carry_valid_links() {
        use chronos_core::model::Relation;
        let plan = generate(&GenConfig {
            events: 300,
            bce: true,
            seed: 11,
        });
        let event_ids: std::collections::HashSet<String> = plan
            .nodes
            .iter()
            .filter(|n| matches!(n, Node::Event(_)))
            .map(|n| n.id().to_string())
            .collect();

        let mut total_links = 0;
        for n in &plan.nodes {
            if let Node::Event(e) = n {
                for l in &e.links {
                    total_links += 1;
                    // causes / part_of target other events that exist.
                    if matches!(l.relation, Relation::Causes | Relation::PartOf) {
                        assert!(event_ids.contains(&l.to), "dangling event link: {}", l.to);
                        assert_ne!(l.to, e.id, "self-link generated");
                    }
                }
            }
        }
        assert!(total_links > 0, "no links generated");
    }

    #[test]
    fn problem_files_present_and_pathed() {
        let plan = generate(&GenConfig {
            events: 100,
            bce: true,
            seed: 2,
        });
        assert!(!plan.problem_files.is_empty(), "no problem files generated");
        for (path, _contents) in &plan.problem_files {
            assert!(path.ends_with(".md"), "problem path not markdown: {path}");
            assert!(path.contains('/'), "problem path missing dir: {path}");
        }
    }

    #[test]
    fn ids_are_unique() {
        let plan = generate(&GenConfig {
            events: 500,
            bce: true,
            seed: 3,
        });
        let mut ids: Vec<&str> = plan.nodes.iter().map(|n| n.id()).collect();
        ids.sort();
        let before = ids.len();
        ids.dedup();
        assert_eq!(before, ids.len(), "duplicate node id generated");
    }
}

#[cfg(test)]
mod date_tests {
    use super::*;
    use crate::rng::Rng;
    use chronos_core::Edtf;

    #[test]
    fn every_generated_date_parses() {
        let mut r = Rng::new(99);
        for _ in 0..2000 {
            let raw = gen_date_raw(&mut r);
            // Range forms contain '/'; parse each endpoint, else parse whole.
            if let Some((a, b)) = raw.split_once('/') {
                assert!(Edtf::parse(a).is_ok(), "bad range start: {raw}");
                if b != ".." {
                    assert!(Edtf::parse(b).is_ok(), "bad range end: {raw}");
                }
            } else {
                assert!(Edtf::parse(&raw).is_ok(), "unparseable: {raw}");
            }
        }
    }

    #[test]
    fn covers_bce_when_enabled() {
        let mut r = Rng::new(1);
        let mut saw_bce = false;
        for _ in 0..500 {
            if gen_date_raw_in(&mut r, -3000, 2026, true).starts_with('-') {
                saw_bce = true;
                break;
            }
        }
        assert!(
            saw_bce,
            "BCE-enabled generation never produced a negative year"
        );
    }
}
