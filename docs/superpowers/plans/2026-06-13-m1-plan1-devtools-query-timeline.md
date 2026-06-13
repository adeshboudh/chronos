# M1 Plan 1 — Synthetic Vault Generator + `query_timeline` Backend

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the deterministic `chronos-devtools` vault generator (feeds the M1 timeline spike and the perf benches) and the `query_timeline` backend command (window-overlap query over the index), so M1 Plan 2 (the timeline canvas spike) has both its data and its data source.

**Architecture:** A new `chronos-devtools` binary crate generates a reproducible vault of N events (BCE→2026, mixed precision/range/circa, entity webs, `part_of` chains, deliberate problem files) by building `chronos_core::Node` values and writing them through `serialize_node`. The `query_timeline` query lands in `chronos-index` as a window-overlap SQL read (reusing the existing `Filters` WHERE-builder), surfaced through a thin `src-tauri` command wrapper and exported to TypeScript via the existing tauri-specta path. No new runtime deps in core/index; the generator uses a hand-rolled seeded PRNG (zero deps, fully deterministic).

**Tech Stack:** Rust (`rusqlite`, `chronos-core`, `chronos-index`), Tauri v2 + tauri-specta, `criterion` (benches), `clap` (devtools CLI).

---

## M1 Roadmap (context — this plan is Plan 1 of 3)

M1 is the timeline milestone (the technical spike, vision §15). It ships as three sequenced sub-plans, each its own spec→plan→merge cycle like M0:

1. **Plan 1 (this doc):** `chronos-devtools` generator + `query_timeline` backend. Pure backend; no UI. Unblocks everything else.
2. **Plan 2:** Timeline frontend spike — canvas track + DOM overlay, continuous viewport math, the pure `src/timeline/` bucket→cluster→lane-pack pipeline (vitest-covered), and the **60 fps spike gate** (SD-8.3 exit criteria) measured on the 5k vault Plan 1 produces. If the gate fails, clustering moves to Rust behind `mode="clustered"` — the `query_timeline` API in Plan 1 already carries the `mode` parameter so that pivot does not break the contract (SD-2.1).
3. **Plan 3:** `rename_node` command + UI (rewrite all inbound references across the vault, SD-12 M1 row).

Plan 1 deliberately ships `mode="raw"` only and a forward-compatible `mode` parameter; the empirical outcome of Plan 2 decides whether `clustered` is ever implemented.

---

## What already exists (M0 — do not rebuild)

- `chronos-core`: `Edtf::parse`, `span_start`/`span_end`, `Precision`, `EventDate`, `Node`/`Event`/`Entity`/`Concept`/`Link`/`Relation`, `serialize_node(&Node) -> String`, `slugify`.
- `chronos-index`: `nodes` table with `sort_key`, `sort_key_end`, `ongoing`, `precision`, `circa` columns + `idx_nodes_window ON nodes(sort_key, sort_key_end)`; `Filters` + `build_where()`; `Index::open_in_memory()`, `Index::full_build()`, `Index::incremental()`; test helper `crate::testutil::vault_with(&[(path, contents)])`.
- `src-tauri`: 7 commands with the `*_impl` + `#[tauri::command] #[specta::specta]` wrapper pattern; `specta_builder()` + `export_bindings` test exporting `src/bindings.ts`.

## File Structure

**Create:**
- `crates/chronos-devtools/Cargo.toml` — bin crate; deps `chronos-core` (path), `clap` (derive).
- `crates/chronos-devtools/src/main.rs` — CLI entry: `gen` subcommand → calls `gen::generate` → writes files.
- `crates/chronos-devtools/src/rng.rs` — seeded xorshift64 PRNG (deterministic, zero deps).
- `crates/chronos-devtools/src/gen.rs` — pure generation: dates, event/entity/concept nodes, link webs, problem files. Returns an in-memory plan; main writes it.
- `crates/chronos-index/benches/window.rs` — criterion bench: window query latency + reindex on a generated vault.

**Modify:**
- `Cargo.toml` (workspace) — add `crates/chronos-devtools` to `members`; add `criterion` to `[workspace.dependencies]`.
- `crates/chronos-index/Cargo.toml` — add `[dev-dependencies] criterion` + `[[bench]] name = "window", harness = false`.
- `crates/chronos-index/src/queries.rs` — add `TimelineWindow`, `TimelineMark`, `TimelineSlice` types + `Index::query_timeline`.
- `src-tauri/src/commands.rs` — add `query_timeline_impl` + `query_timeline` wrapper.
- `src-tauri/src/main.rs` — register `query_timeline` in both `collect_commands!` lists (the `main` builder and `specta_builder`).
- `src/bindings.ts` — regenerated (not hand-edited).

---

# Part A — `chronos-devtools` generator

### Task 1: Scaffold the `chronos-devtools` crate

**Files:**
- Create: `crates/chronos-devtools/Cargo.toml`
- Create: `crates/chronos-devtools/src/main.rs`
- Create: `crates/chronos-devtools/src/rng.rs`
- Create: `crates/chronos-devtools/src/gen.rs`
- Modify: `Cargo.toml` (workspace root)

- [ ] **Step 1: Add the crate to the workspace members**

In root `Cargo.toml`, change the `members` line:

```toml
members = ["crates/chronos-core", "crates/chronos-index", "crates/chronos-devtools", "src-tauri"]
```

- [ ] **Step 2: Write the crate manifest**

`crates/chronos-devtools/Cargo.toml`:

```toml
[package]
name = "chronos-devtools"
version = "0.1.0"
edition = "2024"

[[bin]]
name = "chronos-devtools"
path = "src/main.rs"

[dependencies]
chronos-core = { path = "../chronos-core" }
clap = { version = "4", features = ["derive"] }
```

- [ ] **Step 3: Write placeholder modules so the crate compiles**

`crates/chronos-devtools/src/rng.rs`:

```rust
//! Deterministic xorshift64 PRNG — no external dep, reproducible across runs.

pub struct Rng {
    state: u64,
}

impl Rng {
    pub fn new(seed: u64) -> Rng {
        // xorshift64 must never be seeded with 0.
        Rng { state: if seed == 0 { 0x9E3779B97F4A7C15 } else { seed } }
    }

    pub fn next_u64(&mut self) -> u64 {
        let mut x = self.state;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.state = x;
        x
    }

    /// Uniform in `[0, n)`. `n` must be > 0.
    pub fn below(&mut self, n: u64) -> u64 {
        self.next_u64() % n
    }

    /// Inclusive range `[lo, hi]`.
    pub fn range_i64(&mut self, lo: i64, hi: i64) -> i64 {
        debug_assert!(lo <= hi);
        let span = (hi - lo + 1) as u64;
        lo + (self.below(span) as i64)
    }

    /// True with probability `pct/100`.
    pub fn chance(&mut self, pct: u64) -> bool {
        self.below(100) < pct
    }

    /// Pick one element index in `[0, len)`. `len` must be > 0.
    pub fn pick(&mut self, len: usize) -> usize {
        (self.below(len as u64)) as usize
    }
}
```

`crates/chronos-devtools/src/gen.rs`:

```rust
//! Pure generation of a synthetic vault. Builds `chronos_core::Node` values;
//! the caller serializes + writes them.
```

`crates/chronos-devtools/src/main.rs`:

```rust
mod gen;
mod rng;

fn main() {
    println!("chronos-devtools");
}
```

- [ ] **Step 4: Verify the workspace builds**

Run: `cargo build -p chronos-devtools`
Expected: `Finished` (no errors). Unused-code warnings are acceptable at this stage.

- [ ] **Step 5: Commit**

```bash
git add Cargo.toml crates/chronos-devtools
git commit -m "build(devtools): scaffold chronos-devtools crate"
```

---

### Task 2: Deterministic PRNG test

**Files:**
- Modify: `crates/chronos-devtools/src/rng.rs`

- [ ] **Step 1: Write the failing test**

Append to `crates/chronos-devtools/src/rng.rs`:

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn same_seed_same_sequence() {
        let mut a = Rng::new(42);
        let mut b = Rng::new(42);
        let seq_a: Vec<u64> = (0..8).map(|_| a.next_u64()).collect();
        let seq_b: Vec<u64> = (0..8).map(|_| b.next_u64()).collect();
        assert_eq!(seq_a, seq_b);
    }

    #[test]
    fn different_seed_diverges() {
        let mut a = Rng::new(1);
        let mut b = Rng::new(2);
        assert_ne!(a.next_u64(), b.next_u64());
    }

    #[test]
    fn range_stays_in_bounds() {
        let mut r = Rng::new(7);
        for _ in 0..1000 {
            let v = r.range_i64(-3000, 2026);
            assert!((-3000..=2026).contains(&v));
        }
    }
}
```

- [ ] **Step 2: Run the test**

Run: `cargo test -p chronos-devtools rng`
Expected: 3 tests PASS (the implementation from Task 1 already satisfies them).

- [ ] **Step 3: Commit**

```bash
git add crates/chronos-devtools/src/rng.rs
git commit -m "test(devtools): deterministic PRNG"
```

---

### Task 3: Date generation

Produces raw EDTF strings spanning the supported subset. Every generated string MUST parse through `Edtf::parse` — the test enforces this, which doubles as a guard that the generator never emits a form M0's parser rejects.

**Supported forms emitted** (vision §6 / SD-6): day `YYYY-MM-DD`, month `YYYY-MM`, year `YYYY`, decade `YYYX`, century `YYXX`, circa `~YYYY`, BCE astronomical `-NNNN`, closed range `A/B`, open range `A/..`.

**Files:**
- Modify: `crates/chronos-devtools/src/gen.rs`

- [ ] **Step 1: Write the failing test**

Append to `crates/chronos-devtools/src/gen.rs`:

```rust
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
        assert!(saw_bce, "BCE-enabled generation never produced a negative year");
    }
}
```

- [ ] **Step 2: Run to verify failure**

Run: `cargo test -p chronos-devtools date_tests`
Expected: FAIL — `gen_date_raw` / `gen_date_raw_in` not defined.

- [ ] **Step 3: Implement date generation**

Add to `crates/chronos-devtools/src/gen.rs` (above the `#[cfg(test)]` block):

```rust
use crate::rng::Rng;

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
    match r.below(100) {
        0..=49 => format!("{:04}-{:02}-{:02}", year, r.range_i64(1, 12), r.range_i64(1, 28)),
        50..=64 => format!("{:04}-{:02}", year, r.range_i64(1, 12)),
        65..=79 => format!("{year:04}"),
        80..=86 => format!("{}X", year / 10), // decade, e.g. 194X
        87..=90 => format!("{}XX", year / 100), // century, e.g. 19XX
        91..=94 => format!("~{year:04}"),       // circa
        95..=98 => {
            // closed range of 1..=10 years
            let end = (year + r.range_i64(1, 10)).min(hi);
            format!("{year:04}/{end:04}")
        }
        _ => format!("{year:04}/.."), // open / ongoing range
    }
}
```

> Note on `{:04}` and negatives: Rust formats `-2599` as `-2599` (the `04` pads positives to 4 digits; negative years print with the sign and their natural width). `Edtf::parse` accepts the bare `-NNNN` astronomical form (M0).

- [ ] **Step 4: Run to verify passing**

Run: `cargo test -p chronos-devtools date_tests`
Expected: 2 tests PASS. If `every_generated_date_parses` fails on a specific form, that form is outside M0's parser subset — remove that arm rather than widening the parser (parser scope is frozen for M1 Plan 1).

- [ ] **Step 5: Commit**

```bash
git add crates/chronos-devtools/src/gen.rs
git commit -m "feat(devtools): EDTF-subset date generation"
```

---

### Task 4: Generate a vault plan (events + entities + concepts)

`generate()` returns a `Vec<Node>` plus a list of raw "problem files" (Task 6). This task covers the valid nodes; links come in Task 5, problems in Task 6.

**Files:**
- Modify: `crates/chronos-devtools/src/gen.rs`

- [ ] **Step 1: Write the failing test**

Append to the `date_tests` module's file a new test module:

```rust
#[cfg(test)]
mod plan_tests {
    use super::*;
    use chronos_core::model::Node;

    #[test]
    fn generate_is_deterministic_and_sized() {
        let a = generate(&GenConfig { events: 200, bce: true, seed: 5 });
        let b = generate(&GenConfig { events: 200, bce: true, seed: 5 });
        // Same seed → identical ids in identical order.
        let ids_a: Vec<&str> = a.nodes.iter().map(|n| n.id()).collect();
        let ids_b: Vec<&str> = b.nodes.iter().map(|n| n.id()).collect();
        assert_eq!(ids_a, ids_b);

        let events = a.nodes.iter().filter(|n| matches!(n, Node::Event(_))).count();
        assert_eq!(events, 200);
        // Entities + concepts pools exist so events have something to reference.
        assert!(a.nodes.iter().any(|n| matches!(n, Node::Entity(_))));
        assert!(a.nodes.iter().any(|n| matches!(n, Node::Concept(_))));
    }

    #[test]
    fn ids_are_unique() {
        let plan = generate(&GenConfig { events: 500, bce: true, seed: 3 });
        let mut ids: Vec<&str> = plan.nodes.iter().map(|n| n.id()).collect();
        ids.sort();
        let before = ids.len();
        ids.dedup();
        assert_eq!(before, ids.len(), "duplicate node id generated");
    }
}
```

- [ ] **Step 2: Run to verify failure**

Run: `cargo test -p chronos-devtools plan_tests`
Expected: FAIL — `generate`, `GenConfig`, `GenPlan` not defined.

- [ ] **Step 3: Implement config, plan, and node generation**

Add to `crates/chronos-devtools/src/gen.rs`:

```rust
use chronos_core::model::{
    Concept, Edtf as _Unused, Entity, EntityType, Event, EventDate, Node,
};

pub struct GenConfig {
    pub events: usize,
    pub bce: bool,
    pub seed: u64,
}

/// The full set of files to write, plus deliberately-broken raw files.
pub struct GenPlan {
    pub nodes: Vec<Node>,
    /// (relative path under vault root, raw file contents) — Task 6.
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
    for i in 0..ENTITY_POOL {
        let entity_type = types[r.pick(types.len())];
        nodes.push(Node::Entity(Entity {
            id: entity_id(i),
            name: format!("Entity {i:03}"),
            aliases: vec![],
            entity_type,
            tags: vec![],
            links: vec![],
            body: format!("Synthetic entity {i}.\n"),
            extra: Default::default(),
        }));
    }

    // Concept pool.
    for i in 0..CONCEPT_POOL {
        nodes.push(Node::Concept(Concept {
            id: concept_id(i),
            name: format!("Concept {i:03}"),
            tags: vec![],
            links: vec![],
            body: format!("Synthetic concept {i}.\n"),
            extra: Default::default(),
        }));
    }

    // Events.
    let tag_pool = ["ancient", "modern", "war", "science", "politics", "art"];
    for i in 0..cfg.events {
        let raw = gen_date_raw_in(&mut r, YEAR_LO, YEAR_HI, cfg.bce);
        let date = parse_event_date(&raw);
        let mut tags = vec![tag_pool[r.pick(tag_pool.len())].to_string()];
        if r.chance(20) {
            tags.push(tag_pool[r.pick(tag_pool.len())].to_string());
        }
        let entities = if r.chance(60) {
            vec![entity_id(r.pick(ENTITY_POOL))]
        } else {
            vec![]
        };
        let concepts = if r.chance(30) {
            vec![concept_id(r.pick(CONCEPT_POOL))]
        } else {
            vec![]
        };
        nodes.push(Node::Event(Event {
            id: event_id(i),
            title: format!("Event {i:04}"),
            date,
            tags,
            entities,
            concepts,
            links: vec![], // populated in Task 5
            body: format!("Synthetic event {i} for the M1 spike.\n"),
            extra: Default::default(),
        }));
    }

    GenPlan { nodes, problem_files: Vec::new() }
}
```

> Delete the stray `Edtf as _Unused` import if clippy flags it; it is only there to remind you `Edtf` lives in `chronos_core`. Prefer the fully-qualified `chronos_core::Edtf` used in `parse_event_date`.

- [ ] **Step 4: Run to verify passing**

Run: `cargo test -p chronos-devtools plan_tests`
Expected: 2 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add crates/chronos-devtools/src/gen.rs
git commit -m "feat(devtools): generate event/entity/concept nodes"
```

---

### Task 5: Link webs (`causes` chains, `involves`, `part_of`)

Adds canonical-direction edges so the graph view (M2) and timeline `part_of` collapse (Plan 2) have real structure. Edges must satisfy `Relation::allowed` so the index does not flag them.

**Files:**
- Modify: `crates/chronos-devtools/src/gen.rs`

- [ ] **Step 1: Write the failing test**

Add to `plan_tests`:

```rust
#[test]
fn events_carry_valid_links() {
    use chronos_core::model::Relation;
    let plan = generate(&GenConfig { events: 300, bce: true, seed: 11 });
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
```

- [ ] **Step 2: Run to verify failure**

Run: `cargo test -p chronos-devtools plan_tests::events_carry_valid_links`
Expected: FAIL — `total_links` is 0 (events have empty `links`).

- [ ] **Step 3: Implement link generation**

In `generate()`, after the event loop builds `nodes` but before `GenPlan { .. }`, insert link wiring. Replace the `links: vec![]` construction by post-processing: collect event ids first, then attach edges.

Change the event loop to push events into a separate `events: Vec<Event>` accumulator, then:

```rust
    // ── link webs ────────────────────────────────────────────────────────────
    // Build edges only after all event ids exist, so targets resolve.
    use chronos_core::model::{Link, Relation};

    let n = events.len();
    for i in 0..n {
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
        // involves: explicit edge to an entity ~25% (in addition to entities[]).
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
        events[i].links = links;
    }

    for e in events {
        nodes.push(Node::Event(e));
    }
```

To make this compile you must refactor the event loop in Task 4: accumulate into `let mut events: Vec<Event> = Vec::new();` and `events.push(Event { .. })` instead of `nodes.push(Node::Event(..))`. The entity/concept pushes stay on `nodes`. Move the `for e in events` push to the very end (after link wiring), so event ids in `nodes` come after entities/concepts — ordering only affects file-write order, not correctness.

- [ ] **Step 4: Run to verify passing**

Run: `cargo test -p chronos-devtools plan_tests`
Expected: all `plan_tests` PASS (determinism + sizing + links).

- [ ] **Step 5: Commit**

```bash
git add crates/chronos-devtools/src/gen.rs
git commit -m "feat(devtools): causes/part_of/involves link webs"
```

---

### Task 6: Deliberate problem files

The Problems panel (M3) and the index's resilience (SD-5.4) need exercising. Inject a small fixed number of broken files: malformed frontmatter, a dangling link target, and a both-directions edge.

**Files:**
- Modify: `crates/chronos-devtools/src/gen.rs`

- [ ] **Step 1: Write the failing test**

Add to `plan_tests`:

```rust
#[test]
fn problem_files_present_and_pathed() {
    let plan = generate(&GenConfig { events: 100, bce: true, seed: 2 });
    assert!(!plan.problem_files.is_empty(), "no problem files generated");
    for (path, _contents) in &plan.problem_files {
        assert!(path.ends_with(".md"), "problem path not markdown: {path}");
        assert!(path.contains('/'), "problem path missing dir: {path}");
    }
}
```

- [ ] **Step 2: Run to verify failure**

Run: `cargo test -p chronos-devtools plan_tests::problem_files_present_and_pathed`
Expected: FAIL — `problem_files` is empty.

- [ ] **Step 3: Implement problem-file injection**

In `generate()`, replace `problem_files: Vec::new()` with a builder:

```rust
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

    GenPlan { nodes, problem_files }
```

- [ ] **Step 4: Run to verify passing**

Run: `cargo test -p chronos-devtools plan_tests`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add crates/chronos-devtools/src/gen.rs
git commit -m "feat(devtools): inject deliberate problem files"
```

---

### Task 7: CLI wiring + file writing

Wire `clap`, write every node via `serialize_node`, write problem files raw, and create the `.vault/config.yaml` so the index treats the output as a real vault.

**Files:**
- Modify: `crates/chronos-devtools/src/main.rs`

- [ ] **Step 1: Implement the CLI and writer**

Replace `crates/chronos-devtools/src/main.rs`:

```rust
mod gen;
mod rng;

use std::fs;
use std::path::PathBuf;

use clap::{Parser, Subcommand};

use chronos_core::serialize_node;

use crate::gen::{generate, GenConfig};

#[derive(Parser)]
#[command(name = "chronos-devtools")]
struct Cli {
    #[command(subcommand)]
    cmd: Cmd,
}

#[derive(Subcommand)]
enum Cmd {
    /// Generate a synthetic vault.
    Gen {
        /// Number of events to generate.
        #[arg(long, default_value_t = 5000)]
        events: usize,
        /// Include BCE (negative astronomical year) dates.
        #[arg(long, default_value_t = false)]
        bce: bool,
        /// Deterministic seed.
        #[arg(long, default_value_t = 1)]
        seed: u64,
        /// Output vault directory (created if missing).
        #[arg(long)]
        out: PathBuf,
    },
}

fn main() {
    let cli = Cli::parse();
    match cli.cmd {
        Cmd::Gen { events, bce, seed, out } => {
            let plan = generate(&GenConfig { events, bce, seed });
            write_vault(&out, &plan);
            println!(
                "wrote {} nodes + {} problem files to {}",
                plan.nodes.len(),
                plan.problem_files.len(),
                out.display()
            );
        }
    }
}

fn write_vault(root: &PathBuf, plan: &crate::gen::GenPlan) {
    // Vault skeleton.
    for dir in ["events", "documents", "entities", "concepts", "claims", "assets", ".vault"] {
        fs::create_dir_all(root.join(dir)).expect("create vault dir");
    }
    fs::write(
        root.join(".vault/config.yaml"),
        "schema_version: 1\n",
    )
    .expect("write config");

    // Valid nodes → kind dir / <id>.md via canonical serialization.
    for node in &plan.nodes {
        let rel = format!("{}/{}.md", node.kind().dir(), node.id());
        fs::write(root.join(rel), serialize_node(node)).expect("write node");
    }

    // Deliberately-broken files, written raw.
    for (rel, contents) in &plan.problem_files {
        fs::write(root.join(rel), contents).expect("write problem file");
    }
}
```

> Confirm `schema_version: 1` matches the value `chronos-core`'s `Vault::init`/`VaultConfig` expects. If M0 uses a different key or value, copy whatever `Vault::init` writes for a fresh vault. If `Vault` exposes a constructor that scaffolds `.vault/config.yaml`, prefer calling it over hand-writing the YAML.

- [ ] **Step 2: Build**

Run: `cargo build -p chronos-devtools`
Expected: `Finished`.

- [ ] **Step 3: Smoke-generate a tiny vault and confirm files exist**

Run:
```bash
cargo run -p chronos-devtools -- gen --events 20 --bce --seed 1 --out /tmp/chronos-smoke
ls /tmp/chronos-smoke/events | head
cat /tmp/chronos-smoke/.vault/config.yaml
```
Expected: `events/` holds `event-0000.md …` plus the three problem files; config prints `schema_version: 1`.

- [ ] **Step 4: Confirm the index can build it**

Add a temporary integration check using the existing index API. Run:
```bash
CHRONOS_VAULT=/tmp/chronos-smoke cargo test -p chronos-app --lib 2>/dev/null || true
```
Then verify manually by reusing index tests, or proceed to Task 8 which formalizes this. (No commit needed for the manual smoke.)

- [ ] **Step 5: Commit**

```bash
git add crates/chronos-devtools/src/main.rs
git commit -m "feat(devtools): gen CLI writes a real vault"
```

---

### Task 8: Generated-vault index smoke test

A test in `chronos-index` (or `chronos-devtools` with an `index` dev-dep) that generates in a tempdir, full-builds, and asserts the dated-event count and that problems were recorded. This is the contract Plan 2's spike relies on.

**Files:**
- Modify: `crates/chronos-devtools/Cargo.toml` (add dev-deps)
- Create: `crates/chronos-devtools/tests/index_smoke.rs`

- [ ] **Step 1: Add dev-dependencies**

In `crates/chronos-devtools/Cargo.toml`:

```toml
[dev-dependencies]
chronos-index = { path = "../chronos-index" }
chronos-core = { path = "../chronos-core" }
tempfile = "3"
```

(`chronos-core` is already a normal dep; listing it under dev-deps is redundant — omit if cargo warns.)

- [ ] **Step 2: Write the failing test**

`crates/chronos-devtools/tests/index_smoke.rs`:

```rust
//! End-to-end: generate → write → index. Guards the M1 spike's data source.

use std::path::PathBuf;

#[test]
fn generated_vault_indexes_with_dated_events_and_problems() {
    // The generator's writer is private to the binary; re-create it minimally
    // here by shelling out is overkill — instead call the public gen API and
    // write through chronos_core like main.rs does.
    use chronos_core::serialize_node;
    use chronos_devtools::gen::{generate, GenConfig};

    let dir = tempfile::tempdir().unwrap();
    let root: PathBuf = dir.path().to_path_buf();
    for d in ["events", "documents", "entities", "concepts", "claims", "assets", ".vault"] {
        std::fs::create_dir_all(root.join(d)).unwrap();
    }
    std::fs::write(root.join(".vault/config.yaml"), "schema_version: 1\n").unwrap();

    let plan = generate(&GenConfig { events: 300, bce: true, seed: 1 });
    for node in &plan.nodes {
        let rel = format!("{}/{}.md", node.kind().dir(), node.id());
        std::fs::write(root.join(rel), serialize_node(node)).unwrap();
    }
    for (rel, contents) in &plan.problem_files {
        std::fs::write(root.join(rel), contents).unwrap();
    }

    let vault = chronos_core::Vault::init(&root).unwrap();
    let mut index = chronos_index::Index::open_in_memory().unwrap();
    let report = index.full_build(&vault).unwrap();

    // 300 events all carry dates → all sortable.
    let page = index
        .list_nodes(Some(chronos_core::model::Kind::Event), &Default::default(), 10_000, 0)
        .unwrap();
    let dated = page.items.iter().filter(|s| s.sort_key.is_some()).count();
    assert!(dated >= 300, "expected ≥300 dated events, got {dated}");

    // The deliberate problem files produced at least one recorded problem.
    let problems = index.list_problems().unwrap();
    assert!(!problems.is_empty(), "no problems recorded from broken files");

    // Reindex report is non-trivial.
    assert!(report.indexed > 0);
}
```

- [ ] **Step 3: Make `gen` reachable from an integration test**

Integration tests see only the crate's public lib API, but `chronos-devtools` is currently a bin-only crate. Add a library target so `chronos_devtools::gen` is importable.

In `crates/chronos-devtools/Cargo.toml`, add above `[[bin]]`:

```toml
[lib]
name = "chronos_devtools"
path = "src/lib.rs"
```

Create `crates/chronos-devtools/src/lib.rs`:

```rust
pub mod gen;
pub mod rng;
```

Change `crates/chronos-devtools/src/main.rs` to consume the lib instead of declaring the modules itself: replace the top `mod gen; mod rng;` and `use crate::gen::...` with:

```rust
use chronos_devtools::gen::{generate, GenConfig};
```

and update the `write_vault` signature reference `crate::gen::GenPlan` → `chronos_devtools::gen::GenPlan`.

- [ ] **Step 4: Run the test**

Run: `cargo test -p chronos-devtools --test index_smoke`
Expected: PASS. If `dated < 300`, a generated date failed to index — check `precision`/`sort_key` population for the offending form.

- [ ] **Step 5: Commit**

```bash
git add crates/chronos-devtools
git commit -m "test(devtools): generated vault indexes with problems"
```

---

# Part B — `query_timeline` backend

### Task 9: Timeline result types

**Files:**
- Modify: `crates/chronos-index/src/queries.rs`

- [ ] **Step 1: Add the types**

Insert after the `Filters` struct (around line 20) in `crates/chronos-index/src/queries.rs`:

```rust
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
```

- [ ] **Step 2: Build**

Run: `cargo build -p chronos-index`
Expected: `Finished` (types unused for now — warnings OK).

- [ ] **Step 3: Commit**

```bash
git add crates/chronos-index/src/queries.rs
git commit -m "feat(index): TimelineWindow/Mark/Slice types"
```

---

### Task 10: `query_timeline` window-overlap query

Overlap semantics (SD-6.3): a node appears in the window if it is dated, starts at or before `win_end`, and either is ongoing or ends at or after `win_start`. Filters reuse `build_where`.

**Files:**
- Modify: `crates/chronos-index/src/queries.rs`

- [ ] **Step 1: Write the failing test**

Add to the `tests` module in `queries.rs` (alongside `built_index`):

```rust
fn timeline_index() -> (tempfile::TempDir, Index) {
    let files: &[(&str, &str)] = &[
        // point inside window
        ("events/inside.md", "---\nkind: event\ntitle: Inside\ndate: 1990\n---\n"),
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
fn timeline_marks_sorted_by_sort_key() {
    use chronos_core::days_from_epoch;
    let (_d, index) = timeline_index();
    let win = TimelineWindow {
        start: days_from_epoch(-5000, 1, 1),
        end: days_from_epoch(3000, 1, 1),
    };
    let slice = index.query_timeline(win, &Filters::default(), 10_000).unwrap();
    let keys: Vec<i64> = slice.marks.iter().map(|m| m.sort_key).collect();
    let mut sorted = keys.clone();
    sorted.sort();
    assert_eq!(keys, sorted, "marks not ordered by sort_key");
}
```

- [ ] **Step 2: Run to verify failure**

Run: `cargo test -p chronos-index timeline`
Expected: FAIL — `query_timeline` not defined.

- [ ] **Step 3: Implement `query_timeline`**

Add a method inside `impl Index` in `queries.rs` (after `list_nodes`):

```rust
    /// Timeline window query (SD-8.3). Overlap semantics: dated nodes whose
    /// span intersects `[win.start, win.end]`. `mode` is accepted at the
    /// command layer; v1 implements `raw` only (SD-2.1). `cap` bounds the row
    /// count; when hit, `truncated` is true.
    pub fn query_timeline(
        &self,
        win: TimelineWindow,
        filters: &Filters,
        cap: i64,
    ) -> Result<TimelineSlice, IndexError> {
        let (where_sql, params) = build_where(None, filters);
        // Fetch cap+1 to detect truncation without a second COUNT query.
        let sql = format!(
            "SELECT id, kind, title, sort_key, sort_key_end, ongoing, precision, circa
             FROM nodes
             WHERE {where_sql}
               AND sort_key IS NOT NULL
               AND sort_key <= ?
               AND (ongoing = 1 OR sort_key_end >= ?)
             ORDER BY sort_key
             LIMIT ?"
        );
        let mut stmt = self.conn.prepare(&sql)?;
        // build_where params are positional and come first; then win.end,
        // win.start, cap+1.
        let mut all: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();
        for p in &params {
            all.push(Box::new(p.clone()));
        }
        all.push(Box::new(win.end));
        all.push(Box::new(win.start));
        all.push(Box::new(cap + 1));

        let rows = stmt.query_map(rusqlite::params_from_iter(all.iter().map(|b| b.as_ref())), |r| {
            Ok(TimelineMark {
                id: r.get(0)?,
                kind: r.get(1)?,
                title: r.get(2)?,
                sort_key: r.get(3)?,
                sort_key_end: r.get(4)?,
                ongoing: r.get::<_, i64>(5)? != 0,
                precision: r.get(6)?,
                circa: r.get::<_, i64>(7)? != 0,
            })
        })?;
        let mut marks = rows.collect::<Result<Vec<_>, _>>()?;
        let truncated = marks.len() as i64 > cap;
        if truncated {
            marks.truncate(cap as usize);
        }
        Ok(TimelineSlice { marks, window: win, truncated })
    }
```

> The `Box<dyn ToSql>` shuffle is needed because `build_where` returns `Vec<String>` while the window bounds are `i64`. If you prefer, bind the string params and the integers in one `rusqlite::params_from_iter` over a `Vec<rusqlite::types::Value>`: push `Value::Text(p.clone())` for each filter param, then `Value::Integer(win.end)`, `Value::Integer(win.start)`, `Value::Integer(cap + 1)`. Either is fine; the `Value` route avoids the trait-object boxing.

- [ ] **Step 4: Run to verify passing**

Run: `cargo test -p chronos-index timeline`
Expected: both tests PASS.

- [ ] **Step 5: Run the full index suite (no regressions)**

Run: `cargo test -p chronos-index`
Expected: all prior tests + 2 new PASS.

- [ ] **Step 6: Commit**

```bash
git add crates/chronos-index/src/queries.rs
git commit -m "feat(index): query_timeline window-overlap query"
```

---

### Task 11: Truncation cap test

**Files:**
- Modify: `crates/chronos-index/src/queries.rs`

- [ ] **Step 1: Write the failing test**

Add to the `tests` module:

```rust
#[test]
fn timeline_truncates_at_cap() {
    use chronos_core::days_from_epoch;
    let (_d, index) = timeline_index();
    let win = TimelineWindow {
        start: days_from_epoch(-5000, 1, 1),
        end: days_from_epoch(3000, 1, 1),
    };
    // Cap below the number of dated nodes in the fixture (5 dated: inside,
    // before, after, straddle, ongoing — all overlap this very wide window).
    let slice = index.query_timeline(win, &Filters::default(), 2).unwrap();
    assert_eq!(slice.marks.len(), 2);
    assert!(slice.truncated);
}
```

- [ ] **Step 2: Run**

Run: `cargo test -p chronos-index timeline_truncates_at_cap`
Expected: PASS (logic already implemented in Task 10).

- [ ] **Step 3: Commit**

```bash
git add crates/chronos-index/src/queries.rs
git commit -m "test(index): query_timeline truncation cap"
```

---

### Task 12: `query_timeline` command wrapper

**Files:**
- Modify: `src-tauri/src/commands.rs`

- [ ] **Step 1: Write the failing test**

Add to the `tests` module in `src-tauri/src/commands.rs` (it already has a `make_handle` helper that bootstraps a tempdir vault — reuse it; if the helper seeds no dated events, write one via `upsert_node_impl` first as the existing tests do):

```rust
#[test]
fn query_timeline_returns_overlapping_events() {
    use chronos_index::{Filters, TimelineWindow};
    let (_dir, h) = make_handle();
    // Seed a dated event through the normal write path.
    let draft = chronos_core::Draft::Event(chronos_core::DraftEvent {
        id: None,
        title: "Spike Event".into(),
        date: chronos_core::model::EventDate::Point(chronos_core::Edtf::parse("1990").unwrap()),
        tags: vec![],
        entities: vec![],
        concepts: vec![],
        links: vec![],
        body: String::new(),
    });
    upsert_node_impl(&h, draft, false, None).unwrap();

    let win = TimelineWindow {
        start: chronos_core::days_from_epoch(1900, 1, 1),
        end: chronos_core::days_from_epoch(2000, 1, 1),
    };
    let slice = query_timeline_impl(&h, win, None, None).unwrap();
    assert!(slice.marks.iter().any(|m| m.title == "Spike Event"));
}
```

> Check the real `DraftEvent` field set before relying on this literal — M0's `DraftEvent` may differ (e.g. `date` typing). If construction is awkward, seed via a raw `vault.write_node` + `index.incremental` instead, mirroring the dogfood tests.

- [ ] **Step 2: Run to verify failure**

Run: `cargo test -p chronos-app --lib query_timeline`
Expected: FAIL — `query_timeline_impl` not defined.

- [ ] **Step 3: Implement the impl + wrapper**

Add the inner fn near the other read impls in `commands.rs`:

```rust
use chronos_index::{TimelineSlice, TimelineWindow};

/// Default safety cap on marks returned for one window (SD-8.3 — raw mode
/// returns the full window; this only guards pathological zoom-outs).
const TIMELINE_CAP: i64 = 20_000;

pub fn query_timeline_impl(
    h: &VaultHandle,
    window: TimelineWindow,
    filters: Option<Filters>,
    mode: Option<String>,
) -> Result<TimelineSlice, ApiError> {
    // v1 implements raw only; any other mode falls back to raw without error so
    // the API contract is forward-compatible with a future Rust clustering path.
    let _ = mode;
    let filters = filters.unwrap_or_default();
    let index = h.index.lock().unwrap();
    Ok(index.query_timeline(window, &filters, TIMELINE_CAP)?)
}
```

Add the command wrapper in the `// ── tauri commands ──` section:

```rust
#[tauri::command]
#[specta::specta]
pub fn query_timeline(
    state: State<'_, VaultHandle>,
    window: TimelineWindow,
    filters: Option<Filters>,
    mode: Option<String>,
) -> Result<TimelineSlice, ApiError> {
    query_timeline_impl(&state, window, filters, mode)
}
```

- [ ] **Step 4: Run to verify passing**

Run: `cargo test -p chronos-app --lib query_timeline`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src-tauri/src/commands.rs
git commit -m "feat(app): query_timeline command wrapper"
```

---

### Task 13: Register the command + regenerate bindings

**Files:**
- Modify: `src-tauri/src/main.rs`
- Regenerate: `src/bindings.ts`

- [ ] **Step 1: Register in both command lists**

In `src-tauri/src/main.rs`, add `commands::query_timeline,` to the `collect_commands![ … ]` macro in BOTH the `main()` builder and the `specta_builder()` fn (they must stay identical). Place it after `commands::reindex,`:

```rust
            commands::list_nodes,
            commands::get_node,
            commands::list_problems,
            commands::reindex,
            commands::query_timeline,
            commands::upsert_node,
            commands::delete_node,
            commands::attach_file,
```

- [ ] **Step 2: Regenerate bindings**

Run: `cargo test -p chronos-app --bin chronos-app export_bindings`
Expected: PASS; `src/bindings.ts` rewritten.

- [ ] **Step 3: Verify the binding exists**

Run: `grep -n "queryTimeline\|TimelineSlice\|TimelineWindow\|TimelineMark" src/bindings.ts`
Expected: matches for the command fn `queryTimeline` and all three types.

- [ ] **Step 4: Frontend type-check still passes**

Run: `npx tsc --noEmit`
Expected: no errors (no frontend consumer yet — Plan 2 adds it).

- [ ] **Step 5: Commit**

```bash
git add src-tauri/src/main.rs src/bindings.ts
git commit -m "feat(app): register query_timeline + regenerate bindings"
```

---

### Task 14: Window-query + reindex benches (perf gate harness)

Criterion benches measuring window-query latency (budget < 30 ms, SD-8.3) and reindex (< 5 s @ 10k, §12), run against a generated vault. These are the harness Plan 2's spike and §12 enforcement reuse; failing numbers here are a signal, not a hard CI gate yet (SD-9.2: wire into CI when the repo gains one).

**Files:**
- Modify: `Cargo.toml` (workspace) — add `criterion` to `[workspace.dependencies]`
- Modify: `crates/chronos-index/Cargo.toml`
- Create: `crates/chronos-index/benches/window.rs`

- [ ] **Step 1: Add criterion to the workspace**

In root `Cargo.toml` `[workspace.dependencies]`:

```toml
criterion = { version = "0.5", features = ["html_reports"] }
```

In `crates/chronos-index/Cargo.toml`:

```toml
[dev-dependencies]
criterion = { workspace = true }
chronos-devtools = { path = "../chronos-devtools" }
tempfile = "3"

[[bench]]
name = "window"
harness = false
```

> `tempfile` may already be a dev-dep — don't duplicate the key.

- [ ] **Step 2: Write the bench**

`crates/chronos-index/benches/window.rs`:

```rust
use std::path::PathBuf;

use criterion::{criterion_group, criterion_main, Criterion};

use chronos_core::{days_from_epoch, serialize_node, Vault};
use chronos_devtools::gen::{generate, GenConfig};
use chronos_index::{Filters, Index, TimelineWindow};

fn build_vault(events: usize) -> (tempfile::TempDir, Index) {
    let dir = tempfile::tempdir().unwrap();
    let root: PathBuf = dir.path().to_path_buf();
    for d in ["events", "documents", "entities", "concepts", "claims", "assets", ".vault"] {
        std::fs::create_dir_all(root.join(d)).unwrap();
    }
    std::fs::write(root.join(".vault/config.yaml"), "schema_version: 1\n").unwrap();
    let plan = generate(&GenConfig { events, bce: true, seed: 1 });
    for node in &plan.nodes {
        let rel = format!("{}/{}.md", node.kind().dir(), node.id());
        std::fs::write(root.join(rel), serialize_node(node)).unwrap();
    }
    let vault = Vault::init(&root).unwrap();
    let mut index = Index::open_in_memory().unwrap();
    index.full_build(&vault).unwrap();
    (dir, index)
}

fn bench_window(c: &mut Criterion) {
    let (_d, index) = build_vault(5000);
    let win = TimelineWindow {
        start: days_from_epoch(1900, 1, 1),
        end: days_from_epoch(2000, 1, 1),
    };
    c.bench_function("query_timeline_5k_century_window", |b| {
        b.iter(|| index.query_timeline(win, &Filters::default(), 20_000).unwrap());
    });
}

fn bench_reindex(c: &mut Criterion) {
    let dir = tempfile::tempdir().unwrap();
    let root: PathBuf = dir.path().to_path_buf();
    for d in ["events", "documents", "entities", "concepts", "claims", "assets", ".vault"] {
        std::fs::create_dir_all(root.join(d)).unwrap();
    }
    std::fs::write(root.join(".vault/config.yaml"), "schema_version: 1\n").unwrap();
    let plan = generate(&GenConfig { events: 10_000, bce: true, seed: 1 });
    for node in &plan.nodes {
        let rel = format!("{}/{}.md", node.kind().dir(), node.id());
        std::fs::write(root.join(rel), serialize_node(node)).unwrap();
    }
    let vault = Vault::init(&root).unwrap();
    c.bench_function("full_build_10k", |b| {
        b.iter(|| {
            let mut index = Index::open_in_memory().unwrap();
            index.full_build(&vault).unwrap();
        });
    });
}

criterion_group!(benches, bench_window, bench_reindex);
criterion_main!(benches);
```

- [ ] **Step 3: Run the benches**

Run: `cargo bench -p chronos-index`
Expected: completes; prints timings. Record whether `query_timeline_5k_century_window` is < 30 ms and `full_build_10k` is < 5 s. These are informational for M1; a miss feeds Plan 2's decision on `mode="clustered"`, not a blocker for this plan's merge.

- [ ] **Step 4: Commit**

```bash
git add Cargo.toml crates/chronos-index/Cargo.toml crates/chronos-index/benches/window.rs
git commit -m "bench(index): window query + 10k reindex"
```

---

## Final verification

- [ ] **Full Rust suite:** `cargo test -p chronos-core -p chronos-index -p chronos-app -p chronos-devtools --lib` (plus `--test index_smoke` for the devtools integration test) — all green.
- [ ] **Lint:** `cargo clippy -p chronos-core -p chronos-index -p chronos-app -p chronos-devtools --all-targets -- -D warnings` — clean. (Add `chronos-devtools` to the `make lint` target.)
- [ ] **Bindings:** `src/bindings.ts` contains `queryTimeline`, `TimelineSlice`, `TimelineWindow`, `TimelineMark`; `npx tsc --noEmit` clean.
- [ ] **Generate the spike vault:** `cargo run -p chronos-devtools -- gen --events 5000 --bce --seed 1 --out /tmp/chronos-5k` — Plan 2 will point `CHRONOS_VAULT` at it.
- [ ] **Update `Makefile`:** add `chronos-devtools` to `test-rust`/`lint`/`fmt` package lists, and a `gen-vault` convenience target:

```makefile
gen-vault:
	cargo run -p chronos-devtools -- gen --events 5000 --bce --seed 1 --out $${CHRONOS_VAULT:-/tmp/chronos-5k}
```

---

## Self-review notes (spec coverage)

- **SD-11.3 generator** (`gen --events 5000 --bce`, deterministic seed, BCE, range/point mix, `part_of` hierarchies, link webs, problem files): Tasks 1–8. ✓
- **SD-7.2 / SD-6.3 `query_timeline`** (window, filters, `mode="raw"`, overlap semantics): Tasks 9–13. ✓
- **SD-2.1 escape hatch** (`mode` param present, raw-only impl, no API break if clustering moves to Rust): Task 12. ✓
- **SD-9.2 perf enforcement** (window < 30 ms, reindex < 5 s benches on synthetic vault): Task 14. ✓
- **Deferred to Plan 2:** canvas rendering, viewport math, `src/timeline/` pipeline, 60 fps gate. **Deferred to Plan 3:** `rename_node`. Both out of scope here by design.
