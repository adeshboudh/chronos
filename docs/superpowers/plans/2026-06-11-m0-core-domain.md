# Chronos M0 Plan 1 — Workspace + chronos-core Domain Crate

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cargo workspace + complete `chronos-core` crate: domain types, EDTF engine, frontmatter parse/serialize, validation, slugs, vault I/O — everything SD-5 of `docs/chronos_system_design.md` specifies, fully tested.

**Architecture:** Pure library crate, no SQLite, no Tauri (SD-2.3 boundaries). Files are source of truth; this crate owns reading, validating, and writing them. Plans 2 (index crate) and 3 (Tauri commands + React shell) build on top.

**Tech Stack:** Rust 2024 edition, `serde` + `serde_yaml_ng` 0.10, `thiserror`, `deunicode`; dev: `proptest`, `tempfile`.

**Design-doc deviation locked in here:** D3's `edtf` crate is **dropped in favor of the sanctioned hand-rolled fallback** — docs.rs review (2026-06-11) shows negative years use `Y-12000` syntax; plain `-2599` (the §6 BCE form) support is unconfirmed and the Precision/interval API doesn't map cleanly to our span model. Task 16 updates the design doc.

**Conventions for every task:** run commands from repo root `/mnt/vol1/PycharmProjects/chronos`. Commit messages: Conventional Commits, subject ≤ 50 chars, no body unless stated, no AI attribution.

---

## File Structure

```
Cargo.toml                          # workspace root (created Task 1)
crates/chronos-core/
├── Cargo.toml                      # Task 1
└── src/
    ├── lib.rs                      # Task 1 (module decls grow per task)
    ├── problem.rs                  # Task 2  — Problem, ProblemCode, Severity
    ├── edtf.rs                     # Tasks 3–7 — date math, Edtf, parse_input
    ├── model.rs                    # Task 8  — Kind, Relation, Link, EventDate, Node + 5 kinds
    ├── frontmatter.rs              # Tasks 9–11 — split, parse→typed, canonical serialize
    ├── validate.rs                 # Task 12 — file-local link rules
    ├── slug.rs                     # Task 13 — slugify + dedupe
    └── vault.rs                    # Tasks 14–15 — layout, config, scan, read/write/attach
```

Responsibilities: `edtf.rs` knows nothing about nodes; `model.rs` knows nothing about YAML; `frontmatter.rs` is the only YAML-touching module; `vault.rs` is the only filesystem-touching module. Tests live in `#[cfg(test)] mod tests` inside each file except cross-module pipeline tests, which go in `frontmatter.rs`/`vault.rs` where the pipeline lives.

---

### Task 1: Workspace + crate scaffold

**Files:**
- Create: `Cargo.toml`
- Create: `crates/chronos-core/Cargo.toml`
- Create: `crates/chronos-core/src/lib.rs`
- Modify: `.gitignore`

- [ ] **Step 1: Root workspace `Cargo.toml`**

```toml
[workspace]
resolver = "3"
members = ["crates/chronos-core"]

[workspace.dependencies]
serde = { version = "1", features = ["derive"] }
serde_yaml_ng = "0.10"
thiserror = "2"
deunicode = "1"
```

- [ ] **Step 2: Crate manifest `crates/chronos-core/Cargo.toml`**

```toml
[package]
name = "chronos-core"
version = "0.1.0"
edition = "2024"

[dependencies]
serde = { workspace = true }
serde_yaml_ng = { workspace = true }
thiserror = { workspace = true }
deunicode = { workspace = true }

[dev-dependencies]
proptest = "1"
tempfile = "3"
```

- [ ] **Step 3: `crates/chronos-core/src/lib.rs`**

```rust
//! Chronos domain crate: vault parsing, validation, EDTF dates, node model.
//! No SQLite, no Tauri — see docs/chronos_system_design.md SD-2.3.
```

(Module declarations are added by later tasks as files appear.)

- [ ] **Step 4: Append to `.gitignore`**

```
target/
```

- [ ] **Step 5: Verify**

Run: `cargo check`
Expected: `Finished` with zero warnings (empty lib).

- [ ] **Step 6: Commit**

```bash
git add Cargo.toml crates/ .gitignore
git commit -m "build: cargo workspace with chronos-core crate"
```

---

### Task 2: Problem type and codes

> **Amended post-review (commit f7b0f3b):** every `ProblemCode` variant carries
> `#[serde(rename = "...")]` matching `as_str()` (wire strings `E_*`/`W_*` go to
> SQLite/IPC, not Rust variant names); the `severity` field is documented as a
> denormalized copy of `code.severity()`; two serde tests added (4 total).

**Files:**
- Create: `crates/chronos-core/src/problem.rs`
- Modify: `crates/chronos-core/src/lib.rs` (add `pub mod problem;`)

- [ ] **Step 1: Write failing test** — append inside `problem.rs` (file won't compile until Step 3; that *is* the failing state):

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codes_have_stable_strings_and_severities() {
        assert_eq!(ProblemCode::YamlParse.as_str(), "E_YAML_PARSE");
        assert_eq!(ProblemCode::DateInvariant.as_str(), "E_DATE_INVARIANT");
        assert_eq!(ProblemCode::AssetMissing.as_str(), "W_ASSET_MISSING");
        assert_eq!(ProblemCode::LinkDangling.severity(), Severity::Warning);
        assert_eq!(ProblemCode::AssetMissing.severity(), Severity::Warning);
        assert_eq!(ProblemCode::Edtf.severity(), Severity::Error);
    }

    #[test]
    fn problem_constructor_fills_severity() {
        let p = Problem::new(ProblemCode::Field, "events/x.md", Some("x"), "missing title");
        assert_eq!(p.severity, Severity::Error);
        assert_eq!(p.node_id.as_deref(), Some("x"));
    }
}
```

- [ ] **Step 2: Implement** — top of `problem.rs`:

```rust
use serde::{Deserialize, Serialize};

/// SD-5.4 problem codes. `E_*` are errors, `W_*` warnings.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ProblemCode {
    YamlParse,
    Kind,
    Field,
    DateInvariant,
    Edtf,
    RelationKind,
    DupDirection,
    LinkDangling,
    SlugDup,
    AssetMissing,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Severity {
    Error,
    Warning,
}

impl ProblemCode {
    pub fn as_str(self) -> &'static str {
        match self {
            ProblemCode::YamlParse => "E_YAML_PARSE",
            ProblemCode::Kind => "E_KIND",
            ProblemCode::Field => "E_FIELD",
            ProblemCode::DateInvariant => "E_DATE_INVARIANT",
            ProblemCode::Edtf => "E_EDTF",
            ProblemCode::RelationKind => "E_RELATION_KIND",
            ProblemCode::DupDirection => "E_DUP_DIRECTION",
            ProblemCode::LinkDangling => "E_LINK_DANGLING",
            ProblemCode::SlugDup => "E_SLUG_DUP",
            ProblemCode::AssetMissing => "W_ASSET_MISSING",
        }
    }

    pub fn severity(self) -> Severity {
        match self {
            ProblemCode::LinkDangling | ProblemCode::AssetMissing => Severity::Warning,
            _ => Severity::Error,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Problem {
    pub code: ProblemCode,
    pub severity: Severity,
    pub message: String,
    /// Vault-relative path, e.g. "events/chatgpt-launch.md".
    pub file_path: String,
    pub node_id: Option<String>,
}

impl Problem {
    pub fn new(
        code: ProblemCode,
        file_path: impl Into<String>,
        node_id: Option<&str>,
        message: impl Into<String>,
    ) -> Self {
        Problem {
            code,
            severity: code.severity(),
            message: message.into(),
            file_path: file_path.into(),
            node_id: node_id.map(str::to_owned),
        }
    }
}
```

Add to `lib.rs`: `pub mod problem;`

- [ ] **Step 3: Run tests**

Run: `cargo test -p chronos-core problem`
Expected: 2 passed.

- [ ] **Step 4: Commit**

```bash
git add crates/chronos-core/src/problem.rs crates/chronos-core/src/lib.rs
git commit -m "feat(core): problem codes with severities"
```

---

### Task 3: Calendar math (days_from_epoch)

**Files:**
- Create: `crates/chronos-core/src/edtf.rs`
- Modify: `crates/chronos-core/src/lib.rs` (add `pub mod edtf;`)

Anchor values below were computed against Python `datetime` (proleptic Gregorian) on 2026-06-11 — they are ground truth, do not "fix" them.

- [ ] **Step 1: Write failing tests** — in `edtf.rs`:

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn epoch_anchors() {
        assert_eq!(days_from_epoch(1970, 1, 1), 0);
        assert_eq!(days_from_epoch(2000, 1, 1), 10_957); // J2000, JDN 2451545
        assert_eq!(days_from_epoch(1947, 8, 15), -8_175);
        assert_eq!(days_from_epoch(2017, 6, 12), 17_329);
        assert_eq!(days_from_epoch(2022, 2, 24), 19_047);
    }

    #[test]
    fn bce_anchors() {
        // astronomical year 0 = 1 BC (§6)
        assert_eq!(days_from_epoch(0, 1, 1), -719_528);
        assert_eq!(days_from_epoch(0, 12, 31), -719_163);
        // -2599 = 2600 BC
        assert_eq!(days_from_epoch(-2599, 1, 1), -1_668_793);
        assert_eq!(days_from_epoch(-2599, 12, 31), -1_668_429);
    }

    #[test]
    fn leap_rules() {
        assert!(is_leap(2000));
        assert!(!is_leap(1900));
        assert!(is_leap(2024));
        assert!(!is_leap(2023));
        assert_eq!(last_day_of_month(2024, 2), 29);
        assert_eq!(last_day_of_month(1900, 2), 28);
        assert_eq!(last_day_of_month(1962, 12), 31);
        assert_eq!(last_day_of_month(1991, 7), 31);
    }

    proptest::proptest! {
        /// Day arithmetic is dense: every date's successor is exactly +1 day.
        #[test]
        fn consecutive_days_differ_by_one(y in -3000i32..3000, m in 1u32..=12, d in 1u32..=27) {
            let a = days_from_epoch(y, m, d);
            let b = days_from_epoch(y, m, d + 1);
            proptest::prop_assert_eq!(b - a, 1);
        }

        /// Dec 31 -> Jan 1 crosses years correctly, BCE included.
        #[test]
        fn year_boundary(y in -3000i32..3000) {
            let a = days_from_epoch(y, 12, 31);
            let b = days_from_epoch(y + 1, 1, 1);
            proptest::prop_assert_eq!(b - a, 1);
        }
    }
}
```

- [ ] **Step 2: Run to verify failure**

Run: `cargo test -p chronos-core edtf`
Expected: compile error — `days_from_epoch` not found.

- [ ] **Step 3: Implement** — top of `edtf.rs`:

```rust
//! EDTF subset engine (§6, SD-5.3). Hand-rolled parser — see plan header
//! for why the `edtf` crate was not used (D3 fallback exercised).

/// Signed days since 1970-01-01 in the proleptic Gregorian calendar.
/// Fliegel–Van Flandern JDN; valid for years > -4700 (all operands stay
/// positive, so Rust's truncating division equals floor division here).
pub fn days_from_epoch(year: i32, month: u32, day: u32) -> i64 {
    debug_assert!(year > -4700, "JDN formula breaks below year -4700");
    let a = (14 - month as i64) / 12;
    let y = year as i64 + 4800 - a;
    let m = month as i64 + 12 * a - 3;
    let jdn = day as i64 + (153 * m + 2) / 5 + 365 * y + y / 4 - y / 100 + y / 400 - 32045;
    jdn - 2_440_588 // JDN of 1970-01-01
}

pub(crate) fn is_leap(year: i32) -> bool {
    (year % 4 == 0 && year % 100 != 0) || year % 400 == 0
}

pub(crate) fn last_day_of_month(year: i32, month: u32) -> u32 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            if is_leap(year) {
                29
            } else {
                28
            }
        }
        _ => unreachable!("month validated before call"),
    }
}
```

Add to `lib.rs`: `pub mod edtf;`

- [ ] **Step 4: Run tests**

Run: `cargo test -p chronos-core edtf`
Expected: 5 passed (3 unit + 2 proptest).

- [ ] **Step 5: Commit**

```bash
git add crates/chronos-core/src/edtf.rs crates/chronos-core/src/lib.rs
git commit -m "feat(core): BCE-safe day arithmetic with anchors"
```

---

### Task 4: Edtf type — ISO forms (day / month / year, BCE)

**Files:**
- Modify: `crates/chronos-core/src/edtf.rs`

- [ ] **Step 1: Write failing tests** — append to `mod tests`:

```rust
    #[test]
    fn parse_day() {
        let e = Edtf::parse("1947-08-15").unwrap();
        assert_eq!(e.precision(), Precision::Day);
        assert_eq!(e.span_start(), -8_175);
        assert_eq!(e.span_end(), -8_175);
        assert!(!e.circa());
        assert_eq!(e.raw(), "1947-08-15");
    }

    #[test]
    fn parse_month_spans_whole_month() {
        let e = Edtf::parse("1991-07").unwrap();
        assert_eq!(e.precision(), Precision::Month);
        assert_eq!(e.span_start(), 7_851);  // 1991-07-01
        assert_eq!(e.span_end(), 7_881);    // 1991-07-31
    }

    #[test]
    fn parse_year_spans_whole_year() {
        let e = Edtf::parse("1962").unwrap();
        assert_eq!(e.precision(), Precision::Year);
        assert_eq!(e.span_start(), -2_922); // 1962-01-01
        assert_eq!(e.span_end(), -2_558);   // 1962-12-31
    }

    #[test]
    fn parse_bce_year() {
        let e = Edtf::parse("-2599").unwrap();
        assert_eq!(e.precision(), Precision::Year);
        assert_eq!(e.span_start(), -1_668_793);
        assert_eq!(e.span_end(), -1_668_429);
    }

    #[test]
    fn parse_zero_padded_year() {
        let e = Edtf::parse("0044").unwrap();
        assert_eq!(e.precision(), Precision::Year);
        assert_eq!(e.raw(), "0044");
    }

    #[test]
    fn rejects_malformed() {
        for bad in ["", "  ", "62", "19620", "1962-13", "1962-00", "1962-02-30",
                    "1900-02-29", "15-08-1947", "1962-1", "abcd", "1962-07-1"] {
            assert!(Edtf::parse(bad).is_err(), "should reject {bad:?}");
        }
    }

    #[test]
    fn leap_day_valid_only_in_leap_years() {
        assert!(Edtf::parse("2024-02-29").is_ok());
        assert!(Edtf::parse("2023-02-29").is_err());
    }
```

- [ ] **Step 2: Run to verify failure**

Run: `cargo test -p chronos-core edtf`
Expected: compile error — `Edtf` not found.

- [ ] **Step 3: Implement** — add to `edtf.rs`:

```rust
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Precision {
    Day,
    Month,
    Year,
    Decade,
    Century,
}

impl Precision {
    pub fn as_str(self) -> &'static str {
        match self {
            Precision::Day => "day",
            Precision::Month => "month",
            Precision::Year => "year",
            Precision::Decade => "decade",
            Precision::Century => "century",
        }
    }
}

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum EdtfError {
    #[error("empty date string")]
    Empty,
    #[error("unsupported or malformed EDTF date: {0:?}")]
    Malformed(String),
}

/// A parsed EDTF-subset date. Always carries its full covered span in
/// days-from-epoch; a day-precision date has span_start == span_end (SD-5.3).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Edtf {
    raw: String,
    year: i32, // astronomical; for decade/century: first covered year
    month: Option<u32>,
    day: Option<u32>,
    precision: Precision,
    circa: bool,
    span_start: i64,
    span_end: i64,
}

impl Edtf {
    pub fn raw(&self) -> &str {
        &self.raw
    }
    pub fn precision(&self) -> Precision {
        self.precision
    }
    pub fn circa(&self) -> bool {
        self.circa
    }
    pub fn span_start(&self) -> i64 {
        self.span_start
    }
    pub fn span_end(&self) -> i64 {
        self.span_end
    }

    pub fn parse(input: &str) -> Result<Edtf, EdtfError> {
        let trimmed = input.trim();
        if trimmed.is_empty() {
            return Err(EdtfError::Empty);
        }
        let (s, circa) = match trimmed.strip_suffix('~') {
            Some(rest) => (rest, true),
            None => (trimmed, false),
        };
        let malformed = || EdtfError::Malformed(input.to_string());

        // Decade (194X) and century (19XX) handled in Task 5; this match arm
        // is extended there. For now fall through to the ISO forms.

        let (negative, body) = match s.strip_prefix('-') {
            Some(rest) => (true, rest),
            None => (false, s),
        };
        let parts: Vec<&str> = body.split('-').collect();
        if parts.len() > 3 || parts[0].len() != 4 || !all_digits(parts[0]) {
            return Err(malformed());
        }
        let mut year: i32 = parts[0].parse().map_err(|_| malformed())?;
        if negative {
            year = -year;
        }

        let month: Option<u32> = match parts.get(1) {
            None => None,
            Some(p) if p.len() == 2 && all_digits(p) => Some(p.parse().unwrap()),
            Some(_) => return Err(malformed()),
        };
        if let Some(m) = month {
            if !(1..=12).contains(&m) {
                return Err(malformed());
            }
        }

        let day: Option<u32> = match parts.get(2) {
            None => None,
            Some(p) if p.len() == 2 && all_digits(p) => Some(p.parse().unwrap()),
            Some(_) => return Err(malformed()),
        };
        if let Some(d) = day {
            let m = month.expect("split order guarantees month before day");
            if d < 1 || d > last_day_of_month(year, m) {
                return Err(malformed());
            }
        }

        let (precision, span_start, span_end) = match (month, day) {
            (None, None) => (
                Precision::Year,
                days_from_epoch(year, 1, 1),
                days_from_epoch(year, 12, 31),
            ),
            (Some(m), None) => (
                Precision::Month,
                days_from_epoch(year, m, 1),
                days_from_epoch(year, m, last_day_of_month(year, m)),
            ),
            (Some(m), Some(d)) => {
                let x = days_from_epoch(year, m, d);
                (Precision::Day, x, x)
            }
            (None, Some(_)) => unreachable!("day cannot parse without month"),
        };

        Ok(Edtf {
            raw: trimmed.to_string(),
            year,
            month,
            day,
            precision,
            circa,
            span_start,
            span_end,
        })
    }
}

fn all_digits(s: &str) -> bool {
    !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit())
}
```

- [ ] **Step 4: Run tests**

Run: `cargo test -p chronos-core edtf`
Expected: all pass (12 tests so far).

- [ ] **Step 5: Commit**

```bash
git add crates/chronos-core/src/edtf.rs
git commit -m "feat(core): Edtf ISO forms with BCE and spans"
```

---

### Task 5: Edtf — decade, century, circa

**Files:**
- Modify: `crates/chronos-core/src/edtf.rs`

- [ ] **Step 1: Write failing tests** — append to `mod tests`:

```rust
    #[test]
    fn parse_decade() {
        let e = Edtf::parse("194X").unwrap();
        assert_eq!(e.precision(), Precision::Decade);
        assert_eq!(e.span_start(), -10_958); // 1940-01-01
        assert_eq!(e.span_end(), -7_306);    // 1949-12-31
    }

    #[test]
    fn parse_century() {
        let e = Edtf::parse("19XX").unwrap();
        assert_eq!(e.precision(), Precision::Century);
        assert_eq!(e.span_start(), -25_567); // 1900-01-01
        assert_eq!(e.span_end(), 10_956);    // 1999-12-31
    }

    #[test]
    fn parse_circa() {
        let e = Edtf::parse("1947-08~").unwrap();
        assert!(e.circa());
        assert_eq!(e.precision(), Precision::Month);
        assert_eq!(e.raw(), "1947-08~"); // raw keeps the qualifier

        assert!(Edtf::parse("194X~").unwrap().circa());
        assert!(!Edtf::parse("194X").unwrap().circa());
    }

    #[test]
    fn rejects_bad_unspecified() {
        for bad in ["19X", "1XXX", "XXXX", "194X-05", "-194X"] {
            assert!(Edtf::parse(bad).is_err(), "should reject {bad:?}");
        }
    }
```

- [ ] **Step 2: Run to verify failure**

Run: `cargo test -p chronos-core edtf`
Expected: FAIL — `parse_decade`, `parse_century`, `rejects_bad_unspecified` (currently `194X` errors; `194X-05` must keep erroring after the change).

- [ ] **Step 3: Implement** — in `Edtf::parse`, replace the comment line `// Decade (194X) and century (19XX) handled in Task 5 ...` with:

```rust
        if s.len() == 4 && s.ends_with("XX") && all_digits(&s[..2]) {
            let y0: i32 = s[..2].parse::<i32>().unwrap() * 100;
            return Ok(Edtf {
                raw: trimmed.to_string(),
                year: y0,
                month: None,
                day: None,
                precision: Precision::Century,
                circa,
                span_start: days_from_epoch(y0, 1, 1),
                span_end: days_from_epoch(y0 + 99, 12, 31),
            });
        }
        if s.len() == 4 && s.ends_with('X') && all_digits(&s[..3]) {
            let y0: i32 = s[..3].parse::<i32>().unwrap() * 10;
            return Ok(Edtf {
                raw: trimmed.to_string(),
                year: y0,
                month: None,
                day: None,
                precision: Precision::Decade,
                circa,
                span_start: days_from_epoch(y0, 1, 1),
                span_end: days_from_epoch(y0 + 9, 12, 31),
            });
        }
```

(Order matters: the `XX` check must run before the single-`X` check.)

- [ ] **Step 4: Run tests**

Run: `cargo test -p chronos-core edtf`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add crates/chronos-core/src/edtf.rs
git commit -m "feat(core): decade/century forms and circa qualifier"
```

---

### Task 6: Edtf — display and round-trip property

**Files:**
- Modify: `crates/chronos-core/src/edtf.rs`

- [ ] **Step 1: Write failing tests** — append to `mod tests`:

```rust
    #[test]
    fn display_forms() {
        let cases = [
            ("1947-08-15", "15 Aug 1947"),
            ("1991-07", "Jul 1991"),
            ("1962", "1962"),
            ("194X", "1940s"),
            ("19XX", "1900s"),
            ("-2599", "2600 BC"),
            ("0000", "1 BC"),
            ("1947-08~", "c. Aug 1947"),
            ("-2599~", "c. 2600 BC"),
        ];
        for (raw, want) in cases {
            assert_eq!(Edtf::parse(raw).unwrap().display(), want, "for {raw}");
        }
    }

    proptest::proptest! {
        /// Canonical raw strings survive parse -> raw() unchanged, and
        /// re-parsing raw() reproduces an identical value (SD-11.1).
        #[test]
        fn raw_round_trip(
            y in 1i32..=2999, m in 1u32..=12, d in 1u32..=28,
            circa in proptest::bool::ANY, form in 0u8..5
        ) {
            let raw = match form {
                0 => format!("{y:04}-{m:02}-{d:02}"),
                1 => format!("{y:04}-{m:02}"),
                2 => format!("{y:04}"),
                3 => format!("{}X", y / 10),     // decade from y's first 3 digits
                _ => format!("{}XX", y / 100),   // century
            };
            // decade/century prefixes shorter than required reject; skip those
            let raw = match form {
                3 if y < 1000 => format!("{y:04}"),
                4 if y < 1000 => format!("{y:04}"),
                _ => raw,
            };
            let raw = if circa { format!("{raw}~") } else { raw };
            let e = Edtf::parse(&raw).unwrap();
            proptest::prop_assert_eq!(e.raw(), raw.as_str());
            let e2 = Edtf::parse(e.raw()).unwrap();
            proptest::prop_assert_eq!(e, e2);
        }
    }
```

- [ ] **Step 2: Run to verify failure**

Run: `cargo test -p chronos-core edtf`
Expected: compile error — no method `display`.

- [ ] **Step 3: Implement** — add to `edtf.rs`:

```rust
pub(crate) const MONTHS: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

fn format_year(y: i32) -> String {
    if y <= 0 {
        format!("{} BC", 1 - y) // astronomical year 0 = 1 BC (§6)
    } else {
        y.to_string()
    }
}

impl Edtf {
    /// Humanized form (§6: astronomical years never reach the UI).
    pub fn display(&self) -> String {
        let prefix = if self.circa { "c. " } else { "" };
        let core = match self.precision {
            Precision::Decade | Precision::Century => format!("{}s", self.year),
            Precision::Year => format_year(self.year),
            Precision::Month => format!(
                "{} {}",
                MONTHS[(self.month.unwrap() - 1) as usize],
                format_year(self.year)
            ),
            Precision::Day => format!(
                "{} {} {}",
                self.day.unwrap(),
                MONTHS[(self.month.unwrap() - 1) as usize],
                format_year(self.year)
            ),
        };
        format!("{prefix}{core}")
    }
}
```

- [ ] **Step 4: Run tests**

Run: `cargo test -p chronos-core edtf`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add crates/chronos-core/src/edtf.rs
git commit -m "feat(core): humanized EDTF display, round-trip prop"
```

---

### Task 7: Natural-language input grammar (`parse_input`)

**Files:**
- Modify: `crates/chronos-core/src/edtf.rs`

This is the SD-5.3 input grammar: what forms accept. Output feeds the `EdtfInput` preview chip via `upsert_node(dry_run)` in plan 3.

- [ ] **Step 1: Write failing tests** — append to `mod tests`:

```rust
    fn point(s: &str) -> Edtf {
        match parse_input(s).unwrap() {
            DateInput::Point(e) => e,
            other => panic!("expected point for {s:?}, got {other:?}"),
        }
    }

    #[test]
    fn input_iso_passthrough() {
        assert_eq!(point("1947-08-15").raw(), "1947-08-15");
        assert_eq!(point("194X").raw(), "194X");
    }

    #[test]
    fn input_natural_days_and_months() {
        assert_eq!(point("15 Aug 1947").raw(), "1947-08-15");
        assert_eq!(point("15 August 1947").raw(), "1947-08-15");
        assert_eq!(point("Aug 1947").raw(), "1947-08");
        assert_eq!(point("august 1947").raw(), "1947-08");
        assert_eq!(point("1962").raw(), "1962");
        assert_eq!(point("44 AD").raw(), "0044");
    }

    #[test]
    fn input_bce() {
        assert_eq!(point("2600 BC").raw(), "-2599");
        assert_eq!(point("2600 BCE").raw(), "-2599");
        assert_eq!(point("600 bc").raw(), "-0599");
        assert_eq!(point("1 BC").raw(), "0000");
    }

    #[test]
    fn input_decades_and_centuries() {
        assert_eq!(point("1940s").raw(), "194X");
        assert_eq!(point("1900s").raw(), "19XX"); // trailing 00s = century
        assert_eq!(point("1800s").raw(), "18XX");
        assert_eq!(point("1840s").raw(), "184X");
    }

    #[test]
    fn input_circa() {
        let e = point("c. Aug 1947");
        assert!(e.circa());
        assert_eq!(e.raw(), "1947-08~");
        assert!(point("circa 1962").circa());
        assert!(point("ca. 1962").circa());
        assert!(point("~1962").circa());
    }

    #[test]
    fn input_ranges() {
        match parse_input("1975-06-25/1977-03-21").unwrap() {
            DateInput::Range { start, end } => {
                assert_eq!(start.raw(), "1975-06-25");
                assert_eq!(end.unwrap().raw(), "1977-03-21");
            }
            other => panic!("got {other:?}"),
        }
        match parse_input("25 Jun 1975 to 21 Mar 1977").unwrap() {
            DateInput::Range { start, end } => {
                assert_eq!(start.raw(), "1975-06-25");
                assert_eq!(end.unwrap().raw(), "1977-03-21");
            }
            other => panic!("got {other:?}"),
        }
        for open in ["2022-02-24/..", "2022-02-24 - ongoing", "24 Feb 2022 – present"] {
            match parse_input(open).unwrap() {
                DateInput::Range { start, end } => {
                    assert_eq!(start.raw(), "2022-02-24", "for {open}");
                    assert!(end.is_none(), "for {open}");
                }
                other => panic!("got {other:?} for {open}"),
            }
        }
    }

    #[test]
    fn input_rejects_garbage() {
        for bad in ["", "soon", "the past", "Augustus 1947", "32 Aug 1947"] {
            assert!(parse_input(bad).is_err(), "should reject {bad:?}");
        }
    }
```

- [ ] **Step 2: Run to verify failure**

Run: `cargo test -p chronos-core edtf`
Expected: compile error — `parse_input` not found.

- [ ] **Step 3: Implement** — add to `edtf.rs`:

```rust
/// A user-entered date: a point or a range (open end = ongoing).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DateInput {
    Point(Edtf),
    Range { start: Edtf, end: Option<Edtf> },
}

/// SD-5.3 input grammar. Accepts ISO/EDTF plus natural forms; returns the
/// canonical Edtf (whose raw() is what gets written to frontmatter).
pub fn parse_input(input: &str) -> Result<DateInput, EdtfError> {
    let s = input.trim();
    if s.is_empty() {
        return Err(EdtfError::Empty);
    }
    if let Some((a, b)) = split_range(s) {
        let start = parse_point(a)?;
        let b = b.trim();
        let end = if b.is_empty()
            || b == ".."
            || b.eq_ignore_ascii_case("ongoing")
            || b.eq_ignore_ascii_case("present")
        {
            None
        } else {
            Some(parse_point(b)?)
        };
        return Ok(DateInput::Range { start, end });
    }
    Ok(DateInput::Point(parse_point(s)?))
}

fn split_range(s: &str) -> Option<(&str, &str)> {
    if let Some(i) = s.find('/') {
        return Some((&s[..i], &s[i + 1..]));
    }
    for sep in [" – ", " — ", " - ", " to "] {
        if let Some(i) = s.find(sep) {
            return Some((&s[..i], &s[i + sep.len()..]));
        }
    }
    None
}

fn strip_circa(s: &str) -> (&str, bool) {
    let lower = s.to_ascii_lowercase();
    for p in ["c. ", "ca. ", "circa ", "c.", "ca."] {
        if lower.starts_with(p) {
            return (s[p.len()..].trim_start(), true);
        }
    }
    if let Some(rest) = s.strip_prefix('~') {
        return (rest.trim_start(), true);
    }
    (s, false)
}

fn with_circa(canonical: String, circa: bool) -> Result<Edtf, EdtfError> {
    let raw = if circa {
        format!("{canonical}~")
    } else {
        canonical
    };
    Edtf::parse(&raw)
}

fn month_from_name(token: &str) -> Option<u32> {
    if token.len() < 3 {
        return None;
    }
    let t = token.to_ascii_lowercase();
    MONTHS
        .iter()
        .position(|m| {
            let full = m.to_ascii_lowercase();
            // accept exact short name or any full-name prefix match ("august")
            t == full || full_month(m).starts_with(&t)
        })
        .map(|i| i as u32 + 1)
}

fn full_month(short: &str) -> String {
    match short {
        "Jan" => "january", "Feb" => "february", "Mar" => "march",
        "Apr" => "april", "May" => "may", "Jun" => "june",
        "Jul" => "july", "Aug" => "august", "Sep" => "september",
        "Oct" => "october", "Nov" => "november", "Dec" => "december",
        _ => unreachable!(),
    }
    .to_string()
}

fn parse_point(s: &str) -> Result<Edtf, EdtfError> {
    let s = s.trim();
    let (s, circa) = strip_circa(s);
    let malformed = || EdtfError::Malformed(s.to_string());

    // "<digits> BC" / "<digits> BCE"
    let lower = s.to_ascii_lowercase();
    for suffix in [" bce", " bc"] {
        if let Some(stripped_len) = lower.strip_suffix(suffix).map(str::len) {
            let year_str = s[..stripped_len].trim();
            if all_digits(year_str) {
                let y: i32 = year_str.parse().map_err(|_| malformed())?;
                let astron = 1 - y; // 2600 BC -> -2599; 1 BC -> 0
                let canonical = if astron == 0 {
                    "0000".to_string()
                } else {
                    format!("-{:04}", -astron)
                };
                return with_circa(canonical, circa);
            }
        }
    }

    // "1940s" / "1900s"
    if let Some(stripped) = s.strip_suffix('s') {
        if stripped.len() == 4 && all_digits(stripped) {
            let canonical = if stripped.ends_with("00") {
                format!("{}XX", &stripped[..2])
            } else {
                format!("{}X", &stripped[..3])
            };
            return with_circa(canonical, circa);
        }
    }

    // "<year> AD" / "<year> CE"
    let s2 = ["ad", "ce"]
        .iter()
        .find_map(|suf| {
            let l = s.to_ascii_lowercase();
            l.strip_suffix(suf).and_then(|stem| {
                stem.ends_with(' ').then(|| s[..stem.len()].trim())
            })
        })
        .unwrap_or(s);
    if all_digits(s2) && s2 != s {
        // year with AD/CE suffix: pad to 4 digits
        let y: i32 = s2.parse().map_err(|_| malformed())?;
        return with_circa(format!("{y:04}"), circa);
    }

    // natural "[day] <month-name> <year>"
    let tokens: Vec<&str> = s2.split_whitespace().collect();
    match tokens.as_slice() {
        [m, y] if month_from_name(m).is_some() && all_digits(y) => {
            let month = month_from_name(m).unwrap();
            let year: i32 = y.parse().map_err(|_| malformed())?;
            return with_circa(format!("{year:04}-{month:02}"), circa);
        }
        [d, m, y] if all_digits(d) && month_from_name(m).is_some() && all_digits(y) => {
            let day: u32 = d.parse().map_err(|_| malformed())?;
            let month = month_from_name(m).unwrap();
            let year: i32 = y.parse().map_err(|_| malformed())?;
            if day < 1 || day > last_day_of_month(year, month) {
                return Err(malformed());
            }
            return with_circa(format!("{year:04}-{month:02}-{day:02}"), circa);
        }
        _ => {}
    }

    // fall through: ISO/EDTF directly
    with_circa(s2.to_string(), circa)
}
```

- [ ] **Step 4: Run tests**

Run: `cargo test -p chronos-core edtf`
Expected: all pass. If `input_rejects_garbage` fails on `"Augustus 1947"`: `month_from_name` must not match `"augustus"` — full-name prefix check is `full_month.starts_with(&t)` (token is a prefix of the month name), which correctly rejects it since `"august"` does not start with `"augustus"`.

- [ ] **Step 5: Commit**

```bash
git add crates/chronos-core/src/edtf.rs
git commit -m "feat(core): natural-language date input grammar"
```

---

### Task 8: Model — kinds, relations, links, EventDate, Node

**Files:**
- Create: `crates/chronos-core/src/model.rs`
- Modify: `crates/chronos-core/src/lib.rs` (add `pub mod model;`)

- [ ] **Step 1: Write failing tests** — in `model.rs`:

```rust
#[cfg(test)]
mod tests {
    use super::*;
    use crate::edtf::Edtf;

    #[test]
    fn canonical_direction_table() {
        use Kind::*;
        use Relation::*;
        // every allowed row from §5.6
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
            (RelatedTo, Entity, Document), // symmetric fallback: anything
        ];
        for (r, f, t) in allowed {
            assert!(r.allowed(f, t), "{r:?} {f:?}->{t:?} should be allowed");
        }
        // spot-check violations
        let denied = [
            (Causes, Document, Event),
            (Causes, Event, Entity),
            (Supports, Event, Claim),
            (Mentions, Document, Event),
            (Involves, Entity, Event), // wrong direction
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
        assert_eq!(ongoing.span_end(), None); // None = ongoing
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
}
```

- [ ] **Step 2: Run to verify failure**

Run: `cargo test -p chronos-core model`
Expected: compile error.

- [ ] **Step 3: Implement** — top of `model.rs`:

```rust
use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::edtf::Edtf;

pub type Extras = BTreeMap<String, serde_yaml_ng::Value>;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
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

    /// Vault directory for this kind (§8.2).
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

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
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

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Confidence {
    Established,
    Likely,
    Disputed,
    Speculative,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EntityType {
    Person,
    Org,
    Place,
    Product,
    Party,
    Institution,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ClaimStatus {
    Open,
    Supported,
    Contested,
    Refuted,
}

/// Typed, annotated edge (§5.6). Field order here IS the canonical
/// frontmatter order (serde serializes struct fields in declaration order).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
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
    #[serde(flatten)]
    pub extra: Extras,
}

/// §5.1 date invariant made unrepresentable-wrong: a constructed EventDate
/// is always either a point or a range.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum EventDate {
    Point(Edtf),
    Range { start: Edtf, end: Option<Edtf> }, // end None = ongoing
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

#[derive(Debug, Clone, PartialEq)]
pub struct Event {
    pub id: String,
    pub title: String,
    pub date: EventDate,
    pub tags: Vec<String>,
    pub entities: Vec<String>,
    pub concepts: Vec<String>,
    pub links: Vec<Link>,
    pub body: String,
    pub extra: Extras,
}

#[derive(Debug, Clone, PartialEq)]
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
    pub extra: Extras,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Entity {
    pub id: String,
    pub name: String,
    pub aliases: Vec<String>,
    pub entity_type: EntityType,
    pub tags: Vec<String>,
    pub links: Vec<Link>,
    pub body: String,
    pub extra: Extras,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Concept {
    pub id: String,
    pub name: String,
    pub tags: Vec<String>,
    pub links: Vec<Link>,
    pub body: String,
    pub extra: Extras,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Claim {
    pub id: String,
    pub statement: String,
    pub status: ClaimStatus,
    pub tags: Vec<String>,
    pub links: Vec<Link>,
    pub body: String,
    pub extra: Extras,
}

#[derive(Debug, Clone, PartialEq)]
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

    /// The display title: `title` | `name` | `statement` per kind (SD-6.2).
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
}
```

Add to `lib.rs`: `pub mod model;`

- [ ] **Step 4: Run tests**

Run: `cargo test -p chronos-core model`
Expected: 5 passed.

- [ ] **Step 5: Commit**

```bash
git add crates/chronos-core/src/model.rs crates/chronos-core/src/lib.rs
git commit -m "feat(core): node model with relation direction table"
```

---

### Task 9: Frontmatter split + lenient raw parse

**Files:**
- Create: `crates/chronos-core/src/frontmatter.rs`
- Modify: `crates/chronos-core/src/lib.rs` (add `pub mod frontmatter;`)

- [ ] **Step 1: Write failing tests** — in `frontmatter.rs`:

```rust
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
        let (yaml, body) = split_frontmatter("---\nkind: event\n---\n").unwrap();
        assert_eq!(body, "");
        // closing delimiter at EOF without trailing newline
        let (yaml2, body2) = split_frontmatter("---\nkind: event\n---").unwrap();
        assert_eq!(yaml2, "kind: event\n");
        assert_eq!(body2, "");
    }

    #[test]
    fn split_rejects_missing_delimiters() {
        assert!(split_frontmatter("kind: event\n").is_none());
        assert!(split_frontmatter("---\nkind: event\n").is_none()); // no closing
        assert!(split_frontmatter("").is_none());
    }

    #[test]
    fn split_body_may_contain_dashes() {
        let content = "---\nkind: event\n---\ntext\n---\nmore\n";
        let (_, body) = split_frontmatter(content).unwrap();
        assert_eq!(body, "text\n---\nmore\n"); // only the FIRST closing line splits
    }
}
```

- [ ] **Step 2: Run to verify failure**

Run: `cargo test -p chronos-core frontmatter`
Expected: compile error.

- [ ] **Step 3: Implement** — top of `frontmatter.rs`:

```rust
//! The only module that touches YAML (SD file-structure rule).

/// Split `---\n<yaml>\n---\n<body>` into (yaml, body).
/// Returns None when delimiters are missing/unclosed (caller emits E_YAML_PARSE).
pub fn split_frontmatter(content: &str) -> Option<(&str, &str)> {
    let rest = content
        .strip_prefix("---\n")
        .or_else(|| content.strip_prefix("---\r\n"))?;
    let mut offset = 0;
    // split_inclusive yields the final chunk WITHOUT '\n', so a closing
    // "---" at EOF still matches after trim_end_matches.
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
```

- [ ] **Step 4: Run tests**

Run: `cargo test -p chronos-core frontmatter`
Expected: 4 passed.

- [ ] **Step 5: Commit**

```bash
git add crates/chronos-core/src/frontmatter.rs crates/chronos-core/src/lib.rs
git commit -m "feat(core): frontmatter splitter"
```

---

### Task 10: parse_node — YAML → typed Node + problems

**Files:**
- Modify: `crates/chronos-core/src/frontmatter.rs`

The lenient path: raw structs hold `Option`/`String` so schema issues become `Problem`s, not serde errors (SD-5.4 "indexed as far as possible").

- [ ] **Step 1: Write failing tests** — append to `mod tests` in `frontmatter.rs`:

```rust
    use crate::model::{Kind, Node, Relation};
    use crate::problem::ProblemCode;

    const EVENT_OK: &str = "---\nkind: event\ntitle: \"ChatGPT launch\"\ndate: 2022-11-30\ntags: [ai]\nentities: [openai]\nlinks:\n  - to: gpt-4-release\n    relation: causes\n    confidence: likely\n---\nIt shipped.\n";

    #[test]
    fn parse_full_event() {
        let out = parse_node("chatgpt-launch", "events/chatgpt-launch.md", EVENT_OK);
        assert_eq!(out.problems, vec![]);
        let Some(Node::Event(e)) = out.node else { panic!("{:?}", out.node) };
        assert_eq!(e.id, "chatgpt-launch");
        assert_eq!(e.title, "ChatGPT launch");
        assert_eq!(e.date.span_start(), crate::edtf::days_from_epoch(2022, 11, 30));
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
        assert!(matches!(out.node, Some(Node::Document(_))), "{:?}", out.problems);

        let ent = "---\nkind: entity\nname: OpenAI\ntype: org\naliases: [Open AI]\n---\n";
        let out = parse_node("openai", "entities/openai.md", ent);
        let Some(Node::Entity(e)) = out.node else { panic!("{:?}", out.problems) };
        assert_eq!(e.aliases, vec!["Open AI"]);

        let con = "---\nkind: concept\nname: Scaling laws\n---\n";
        assert!(matches!(
            parse_node("scaling-laws", "concepts/scaling-laws.md", con).node,
            Some(Node::Concept(_))
        ));

        let clm = "---\nkind: claim\nstatement: \"Scaling drove LLM progress\"\nstatus: contested\n---\n";
        let out = parse_node("scaling-claim", "claims/scaling-claim.md", clm);
        let Some(Node::Claim(c)) = out.node else { panic!("{:?}", out.problems) };
        assert_eq!(c.status, crate::model::ClaimStatus::Contested);
    }

    #[test]
    fn range_and_ongoing_events() {
        let r = "---\nkind: event\ntitle: The Emergency\nstart_date: 1975-06-25\nend_date: 1977-03-21\n---\n";
        let out = parse_node("emergency", "events/emergency.md", r);
        let Some(Node::Event(e)) = out.node else { panic!() };
        assert_eq!(e.date.span_end(), Some(crate::edtf::days_from_epoch(1977, 3, 21)));

        // empty end_date = ongoing (§5.1); absent end_date treated the same
        for fragment in ["end_date: \"\"\n", ""] {
            let y = format!(
                "---\nkind: event\ntitle: War\nstart_date: 2022-02-24\n{fragment}---\n"
            );
            let out = parse_node("war", "events/war.md", &y);
            let Some(Node::Event(e)) = out.node else { panic!("{:?}", out.problems) };
            assert_eq!(e.date.span_end(), None, "for fragment {fragment:?}");
        }
    }

    #[test]
    fn problem_paths() {
        // no frontmatter
        let out = parse_node("x", "events/x.md", "just text");
        assert!(out.node.is_none());
        assert_eq!(out.problems[0].code, ProblemCode::YamlParse);

        // broken yaml
        let out = parse_node("x", "events/x.md", "---\nkind: [unclosed\n---\n");
        assert_eq!(out.problems[0].code, ProblemCode::YamlParse);

        // unknown kind
        let out = parse_node("x", "events/x.md", "---\nkind: meeting\ntitle: T\n---\n");
        assert_eq!(out.problems[0].code, ProblemCode::Kind);
        assert!(out.node.is_none());

        // missing title
        let out = parse_node("x", "events/x.md", "---\nkind: event\ndate: 1962\n---\n");
        assert_eq!(out.problems[0].code, ProblemCode::Field);
        assert!(out.node.is_none());

        // date invariant: both forms
        let out = parse_node(
            "x", "events/x.md",
            "---\nkind: event\ntitle: T\ndate: 1962\nstart_date: 1963\n---\n",
        );
        assert_eq!(out.problems[0].code, ProblemCode::DateInvariant);

        // date invariant: neither
        let out = parse_node("x", "events/x.md", "---\nkind: event\ntitle: T\n---\n");
        assert_eq!(out.problems[0].code, ProblemCode::DateInvariant);

        // invalid EDTF
        let out = parse_node(
            "x", "events/x.md",
            "---\nkind: event\ntitle: T\ndate: 1962-13\n---\n",
        );
        assert_eq!(out.problems[0].code, ProblemCode::Edtf);

        // bad link survives: node kept, link dropped, problem recorded
        let out = parse_node(
            "x", "events/x.md",
            "---\nkind: event\ntitle: T\ndate: 1962\nlinks:\n  - to: y\n    relation: caused_by\n---\n",
        );
        assert_eq!(out.problems[0].code, ProblemCode::Field);
        let Some(Node::Event(e)) = out.node else { panic!() };
        assert!(e.links.is_empty());
    }

    #[test]
    fn unknown_fields_are_preserved_in_extra() {
        let y = "---\nkind: concept\nname: X\nmy_custom: keepme\n---\n";
        let out = parse_node("x", "concepts/x.md", y);
        let Some(Node::Concept(c)) = out.node else { panic!("{:?}", out.problems) };
        assert_eq!(
            c.extra.get("my_custom").and_then(|v| v.as_str()),
            Some("keepme")
        );
        assert!(!c.extra.contains_key("kind"), "kind must not leak into extras");
    }
```

- [ ] **Step 2: Run to verify failure**

Run: `cargo test -p chronos-core frontmatter`
Expected: compile error — `parse_node` not found.

- [ ] **Step 3: Implement** — add to `frontmatter.rs`:

```rust
use std::collections::BTreeMap;

use serde::Deserialize;
use serde_yaml_ng::Value;

use crate::edtf::Edtf;
use crate::model::{
    Claim, ClaimStatus, Concept, Confidence, Document, Entity, EntityType, Event, EventDate,
    Extras, Kind, Link, Node, Relation,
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
    date: Option<String>,
    start_date: Option<String>,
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
struct RawEntity {
    name: Option<String>,
    #[serde(default)]
    aliases: Vec<String>,
    #[serde(rename = "type")]
    entity_type: Option<String>,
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
    let mut ctx = Ctx { id, file_path, problems: Vec::new() };

    let Some((yaml, body)) = split_frontmatter(content) else {
        ctx.push(ProblemCode::YamlParse, "missing or unclosed frontmatter delimiters");
        return ParseOutcome { node: None, problems: ctx.problems };
    };

    let value: Value = match serde_yaml_ng::from_str(yaml) {
        Ok(v) => v,
        Err(e) => {
            ctx.push(ProblemCode::YamlParse, format!("invalid YAML: {e}"));
            return ParseOutcome { node: None, problems: ctx.problems };
        }
    };

    let kind = match value.get("kind").and_then(Value::as_str) {
        Some(s) => match Kind::from_str(s) {
            Some(k) => k,
            None => {
                ctx.push(ProblemCode::Kind, format!("unknown kind: {s:?}"));
                return ParseOutcome { node: None, problems: ctx.problems };
            }
        },
        None => {
            ctx.push(ProblemCode::Kind, "missing kind field");
            return ParseOutcome { node: None, problems: ctx.problems };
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

    ParseOutcome { node, problems: ctx.problems }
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
    extra.remove("kind"); // captured by flatten; kind is structural, not user data
    extra
}

fn required(field: &'static str, v: Option<String>, ctx: &mut Ctx) -> Option<String> {
    match v {
        Some(s) if !s.trim().is_empty() => Some(s),
        _ => {
            ctx.push(ProblemCode::Field, format!("missing required field: {field}"));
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
                    format!("links[{i}]: unknown relation {:?}", raw.relation.as_deref().unwrap_or("")),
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
                ctx.push(ProblemCode::Field, format!("links[{i}]: unknown confidence {other:?}"));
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
            ctx.push(ProblemCode::DateInvariant, "event has both date and start_date (§5.1)");
            None
        }
        (true, true) => {
            ctx.push(ProblemCode::DateInvariant, "event has neither date nor start_date (§5.1)");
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
                Some(s) if s.trim().is_empty() => None, // ongoing (§5.1)
                Some(s) => parse_edtf_field("end_date", s, ctx), // bad end -> problem, range kept open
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
            ctx.push(ProblemCode::Field, format!("unknown entity type: {other:?}"));
            return None;
        }
        None => {
            ctx.push(ProblemCode::Field, "missing required field: type");
            return None;
        }
    };
    Some(Node::Entity(Entity {
        id: ctx.id.to_string(),
        name,
        aliases: raw.aliases,
        entity_type,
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
            ctx.push(ProblemCode::Field, format!("unknown claim status: {other:?}"));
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
```

Note: `BTreeMap` import is used by the `Extras` alias via `model`; remove the local `use std::collections::BTreeMap;` if the compiler flags it unused.

- [ ] **Step 4: Run tests**

Run: `cargo test -p chronos-core frontmatter`
Expected: all pass (split tests + 6 new).

- [ ] **Step 5: Commit**

```bash
git add crates/chronos-core/src/frontmatter.rs
git commit -m "feat(core): lenient frontmatter parse with problems"
```

---

### Task 11: Canonical serialization + round-trip

**Files:**
- Modify: `crates/chronos-core/src/frontmatter.rs`

- [ ] **Step 1: Write failing tests** — append to `mod tests`:

```rust
    #[test]
    fn serialize_round_trips_every_kind() {
        let inputs = [
            ("chatgpt-launch", "events/chatgpt-launch.md", EVENT_OK),
            ("aiayn", "documents/aiayn.md",
             "---\nkind: document\ntitle: Paper\nurl: https://example.com\nsource: arXiv\n---\nNotes.\n"),
            ("openai", "entities/openai.md",
             "---\nkind: entity\nname: OpenAI\ntype: org\naliases: [Open AI]\n---\n"),
            ("scaling", "concepts/scaling.md", "---\nkind: concept\nname: Scaling\n---\n"),
            ("claim-x", "claims/claim-x.md",
             "---\nkind: claim\nstatement: S\nstatus: refuted\n---\nWhy.\n"),
        ];
        for (id, path, content) in inputs {
            let n1 = parse_node(id, path, content).node.unwrap();
            let written = serialize_node(&n1);
            let n2 = parse_node(id, path, &written).node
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
        assert_eq!(keys, vec!["kind", "title", "date", "tags", "entities", "links"]);
    }

    #[test]
    fn serialize_ongoing_range_emits_empty_end_date() {
        let y = "---\nkind: event\ntitle: War\nstart_date: 2022-02-24\n---\n";
        let n = parse_node("war", "events/war.md", y).node.unwrap();
        let written = serialize_node(&n);
        assert!(written.contains("start_date: 2022-02-24"));
        assert!(written.contains("end_date: \"\"") || written.contains("end_date: ''"),
                "ongoing must serialize an explicit empty end_date:\n{written}");
    }
```

- [ ] **Step 2: Run to verify failure**

Run: `cargo test -p chronos-core frontmatter`
Expected: compile error — `serialize_node` not found.

- [ ] **Step 3: Implement** — add to `frontmatter.rs`:

```rust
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
/// sorted order, body byte-preserved. YAML comments in frontmatter do not
/// survive — documented trade-off.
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
                        None => insert_str(&mut map, "end_date", ""), // ongoing (§5.1)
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
```

Also add `EventDate` to the existing `use crate::model::{...}` list if not present.

- [ ] **Step 4: Run tests**

Run: `cargo test -p chronos-core frontmatter`
Expected: all pass. If `serialize_canonical_key_order` fails because `serde_yaml_ng::to_string` emits a leading `---\n` document marker: strip it before wrapping (`let yaml = yaml.strip_prefix("---\n").unwrap_or(&yaml).to_string();`) and re-run — the test suite is the arbiter of the emitter's behavior, the round-trip contract must hold either way.

- [ ] **Step 5: Commit**

```bash
git add crates/chronos-core/src/frontmatter.rs
git commit -m "feat(core): canonical frontmatter serialization"
```

---

### Task 12: File-local validation rules

**Files:**
- Create: `crates/chronos-core/src/validate.rs`
- Modify: `crates/chronos-core/src/lib.rs` (add `pub mod validate;`)
- Modify: `crates/chronos-core/src/frontmatter.rs` (wire into `parse_node`)

- [ ] **Step 1: Write failing tests** — in `validate.rs`:

```rust
#[cfg(test)]
mod tests {
    use super::*;
    use crate::frontmatter::parse_node;
    use crate::problem::ProblemCode;

    #[test]
    fn from_side_relation_violation_is_flagged() {
        // an entity cannot be the source of `causes` (Event -> Event only)
        let y = "---\nkind: entity\nname: OpenAI\ntype: org\nlinks:\n  - to: chatgpt-launch\n    relation: causes\n---\n";
        let out = parse_node("openai", "entities/openai.md", y);
        assert!(out.node.is_some(), "node survives (indexed as far as possible)");
        assert!(
            out.problems.iter().any(|p| p.code == ProblemCode::RelationKind),
            "{:?}",
            out.problems
        );
    }

    #[test]
    fn role_only_on_involves() {
        let y = "---\nkind: event\ntitle: T\ndate: 1962\nlinks:\n  - to: x\n    relation: causes\n    role: minister\n---\n";
        let out = parse_node("t", "events/t.md", y);
        assert!(
            out.problems.iter().any(|p| p.code == ProblemCode::Field
                && p.message.contains("role")),
            "{:?}",
            out.problems
        );

        let ok = "---\nkind: event\ntitle: T\ndate: 1962\nlinks:\n  - to: x\n    relation: involves\n    role: minister\n---\n";
        let out = parse_node("t", "events/t.md", ok);
        assert!(out.problems.is_empty(), "{:?}", out.problems);
    }

    #[test]
    fn clean_node_has_no_problems() {
        let y = "---\nkind: document\ntitle: D\nurl: https://x.example\nlinks:\n  - to: some-event\n    relation: supports\n---\n";
        let out = parse_node("d", "documents/d.md", y);
        assert!(out.problems.is_empty(), "{:?}", out.problems);
    }
}
```

- [ ] **Step 2: Run to verify failure**

Run: `cargo test -p chronos-core validate`
Expected: FAIL — `from_side_relation_violation_is_flagged` and `role_only_on_involves` (rules don't exist yet; file compiles only after Step 3 adds the module).

- [ ] **Step 3: Implement** — `validate.rs`:

```rust
//! File-local validation (SD-5.4). Cross-file rules (dangling targets,
//! duplicate-direction edges, slug duplicates, full endpoint-kind checks)
//! need the index and live in chronos-index (plan 2).

use crate::model::{Node, Relation};
use crate::problem::{Problem, ProblemCode};

pub fn validate_node(node: &Node, file_path: &str) -> Vec<Problem> {
    let mut problems = Vec::new();
    let kind = node.kind();
    for (i, link) in node.links().iter().enumerate() {
        if !link.relation.allowed_from(kind) {
            problems.push(Problem::new(
                ProblemCode::RelationKind,
                file_path,
                Some(node.id()),
                format!(
                    "links[{i}]: {} cannot originate from a {} (§5.6)",
                    link.relation.as_str(),
                    kind.as_str()
                ),
            ));
        }
        if link.role.is_some() && link.relation != Relation::Involves {
            problems.push(Problem::new(
                ProblemCode::Field,
                file_path,
                Some(node.id()),
                format!("links[{i}]: role is only valid on involves (§5.6)"),
            ));
        }
    }
    problems
}
```

Wire into `parse_node` in `frontmatter.rs` — replace the final line of `parse_node`:

```rust
    if let Some(n) = &node {
        ctx.problems.extend(crate::validate::validate_node(n, ctx.file_path));
    }
    ParseOutcome { node, problems: ctx.problems }
```

Add to `lib.rs`: `pub mod validate;`

- [ ] **Step 4: Run tests** (full crate — the wiring touches earlier tests)

Run: `cargo test -p chronos-core`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add crates/chronos-core/src/validate.rs crates/chronos-core/src/frontmatter.rs crates/chronos-core/src/lib.rs
git commit -m "feat(core): file-local link validation"
```

---

### Task 13: Slugs

**Files:**
- Create: `crates/chronos-core/src/slug.rs`
- Modify: `crates/chronos-core/src/lib.rs` (add `pub mod slug;`)

- [ ] **Step 1: Write failing tests** — in `slug.rs`:

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn slugify_basics() {
        assert_eq!(slugify("ChatGPT Launch"), "chatgpt-launch");
        assert_eq!(slugify("Attention Is All You Need — Paper"), "attention-is-all-you-need-paper");
        assert_eq!(slugify("  spaces   everywhere  "), "spaces-everywhere");
        assert_eq!(slugify("RBI's 2016 (demonetization!) move"), "rbi-s-2016-demonetization-move");
    }

    #[test]
    fn slugify_transliterates() {
        assert_eq!(slugify("Café Müller"), "cafe-muller");
        assert_eq!(slugify("Jawaharlal Nehru"), "jawaharlal-nehru");
    }

    #[test]
    fn slugify_never_empty() {
        assert_eq!(slugify(""), "untitled");
        assert_eq!(slugify("???"), "untitled");
    }

    #[test]
    fn dedupe_appends_counter() {
        let existing = ["chatgpt-launch", "chatgpt-launch-2"];
        let taken = |s: &str| existing.contains(&s);
        assert_eq!(dedupe("new-slug", taken), "new-slug");
        assert_eq!(dedupe("chatgpt-launch", taken), "chatgpt-launch-3");
    }
}
```

- [ ] **Step 2: Run to verify failure**

Run: `cargo test -p chronos-core slug`
Expected: compile error.

- [ ] **Step 3: Implement** — `slug.rs`:

```rust
//! Slug IDs (§8.5, SD-5.6): lowercase kebab, vault-global uniqueness.

/// Title -> slug: ASCII-fold, lowercase, non-alphanumerics collapse to '-'.
pub fn slugify(title: &str) -> String {
    let ascii = deunicode::deunicode(title);
    let mut out = String::with_capacity(ascii.len());
    let mut pending_hyphen = false;
    for c in ascii.chars() {
        if c.is_ascii_alphanumeric() {
            if pending_hyphen && !out.is_empty() {
                out.push('-');
            }
            pending_hyphen = false;
            out.push(c.to_ascii_lowercase());
        } else {
            pending_hyphen = true;
        }
    }
    if out.is_empty() {
        "untitled".to_string()
    } else {
        out
    }
}

/// First free slug: `base`, then `base-2`, `base-3`, ...
pub fn dedupe(base: &str, taken: impl Fn(&str) -> bool) -> String {
    if !taken(base) {
        return base.to_string();
    }
    let mut n = 2u32;
    loop {
        let candidate = format!("{base}-{n}");
        if !taken(&candidate) {
            return candidate;
        }
        n += 1;
    }
}
```

Add to `lib.rs`: `pub mod slug;`

- [ ] **Step 4: Run tests**

Run: `cargo test -p chronos-core slug`
Expected: 4 passed.

- [ ] **Step 5: Commit**

```bash
git add crates/chronos-core/src/slug.rs crates/chronos-core/src/lib.rs
git commit -m "feat(core): slugify and collision dedupe"
```

---

### Task 14: Vault — init, open, config, scan

**Files:**
- Create: `crates/chronos-core/src/vault.rs`
- Modify: `crates/chronos-core/src/lib.rs` (add `pub mod vault;`)

- [ ] **Step 1: Write failing tests** — in `vault.rs`:

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn init_creates_layout_and_config() {
        let dir = tempfile::tempdir().unwrap();
        let vault = Vault::init(dir.path()).unwrap();
        for d in ["events", "documents", "entities", "concepts", "claims", "assets", ".vault"] {
            assert!(dir.path().join(d).is_dir(), "missing {d}");
        }
        let cfg = vault.config().unwrap();
        assert_eq!(cfg.schema_version, 1);
    }

    #[test]
    fn open_requires_vault_marker() {
        let dir = tempfile::tempdir().unwrap();
        assert!(Vault::open(dir.path()).is_err(), "no .vault/ => not a vault");
        Vault::init(dir.path()).unwrap();
        assert!(Vault::open(dir.path()).is_ok());
    }

    #[test]
    fn scan_finds_md_files_with_kind_and_id() {
        let dir = tempfile::tempdir().unwrap();
        let vault = Vault::init(dir.path()).unwrap();
        std::fs::write(dir.path().join("events/chatgpt-launch.md"), "x").unwrap();
        std::fs::write(dir.path().join("entities/openai.md"), "x").unwrap();
        std::fs::write(dir.path().join("events/notes.txt"), "x").unwrap(); // ignored
        std::fs::write(dir.path().join("events/.hidden.md"), "x").unwrap(); // ignored
        std::fs::write(dir.path().join("assets/paper.pdf"), "x").unwrap(); // never scanned

        let mut entries = vault.scan().unwrap();
        entries.sort_by(|a, b| a.id.cmp(&b.id));
        let ids: Vec<(&str, Kind)> = entries.iter().map(|e| (e.id.as_str(), e.kind_dir)).collect();
        assert_eq!(ids, vec![("chatgpt-launch", Kind::Event), ("openai", Kind::Entity)]);
        assert_eq!(entries[0].rel_path, "events/chatgpt-launch.md");
        assert!(entries[0].mtime > 0);
    }

    #[test]
    fn scan_tolerates_missing_kind_dir() {
        let dir = tempfile::tempdir().unwrap();
        let vault = Vault::init(dir.path()).unwrap();
        std::fs::remove_dir(dir.path().join("claims")).unwrap();
        assert!(vault.scan().unwrap().iter().all(|e| e.kind_dir != Kind::Claim));
    }
}
```

- [ ] **Step 2: Run to verify failure**

Run: `cargo test -p chronos-core vault`
Expected: compile error.

- [ ] **Step 3: Implement** — `vault.rs`:

```rust
//! The only module that touches the filesystem (SD file-structure rule).

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};

use crate::model::Kind;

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
    /// Unix seconds.
    pub mtime: i64,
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
                format!("{} is not a Chronos vault (.vault/ missing)", root.display()),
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
            let cfg = VaultConfig { schema_version: 1, name: None };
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

    /// Walk exactly the five kind directories for `*.md` (SD-5.5).
    pub fn scan(&self) -> io::Result<Vec<ScanEntry>> {
        let mut out = Vec::new();
        for kind in KIND_DIRS {
            let dir = self.root.join(kind.dir());
            let read = match fs::read_dir(&dir) {
                Ok(r) => r,
                Err(e) if e.kind() == io::ErrorKind::NotFound => continue, // tolerated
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
                let mtime = entry
                    .metadata()?
                    .modified()?
                    .duration_since(UNIX_EPOCH)
                    .map(|d| d.as_secs() as i64)
                    .unwrap_or(0);
                out.push(ScanEntry {
                    rel_path: format!("{}/{}", kind.dir(), name),
                    id,
                    kind_dir: kind,
                    path,
                    mtime,
                });
            }
        }
        Ok(out)
    }
}
```

Add to `lib.rs`: `pub mod vault;`

- [ ] **Step 4: Run tests**

Run: `cargo test -p chronos-core vault`
Expected: 4 passed.

- [ ] **Step 5: Commit**

```bash
git add crates/chronos-core/src/vault.rs crates/chronos-core/src/lib.rs
git commit -m "feat(core): vault layout, config, scan"
```

---

### Task 15: Vault — read, atomic write, delete, attach

**Files:**
- Modify: `crates/chronos-core/src/vault.rs`

- [ ] **Step 1: Write failing tests** — append to `mod tests` in `vault.rs`:

```rust
    use crate::model::Node;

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

        // no temp residue in the kind dir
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
        assert!(vault.delete_node(Kind::Concept, "x").is_err(), "double delete errors");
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
```

- [ ] **Step 2: Run to verify failure**

Run: `cargo test -p chronos-core vault`
Expected: compile error — `read_node` etc. not found.

- [ ] **Step 3: Implement** — add to `vault.rs` (inside `impl Vault`), plus imports:

```rust
use crate::frontmatter::{parse_node, serialize_node, ParseOutcome};
use crate::model::Node;
```

```rust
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
        let mut tmp = tempfile::NamedTempFile::new_in(&dir)?;
        tmp.write_all(serialize_node(node).as_bytes())?;
        tmp.flush()?;
        tmp.persist(&target).map_err(|e| e.error)?;
        Ok(target)
    }

    pub fn delete_node(&self, kind: Kind, id: &str) -> io::Result<()> {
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
        Ok(format!("assets/{candidate}"))
    }
```

`tempfile` is currently a dev-dependency; the atomic write needs it at runtime. Move it in `crates/chronos-core/Cargo.toml`:

```toml
[dependencies]
# ... existing ...
tempfile = "3"

[dev-dependencies]
proptest = "1"
```

- [ ] **Step 4: Run tests**

Run: `cargo test -p chronos-core vault`
Expected: all pass (8 vault tests).

- [ ] **Step 5: Commit**

```bash
git add crates/chronos-core/src/vault.rs crates/chronos-core/Cargo.toml
git commit -m "feat(core): node read/write/delete and asset attach"
```

---

### Task 16: Polish — lints, full suite, docs truth

**Files:**
- Modify: `crates/chronos-core/src/lib.rs` (re-exports)
- Modify: `docs/chronos_system_design.md` (D3 + SD-14.2)
- Modify: `CLAUDE.md` (Commands section)

- [ ] **Step 1: Public API re-exports** — `lib.rs` becomes:

```rust
//! Chronos domain crate: vault parsing, validation, EDTF dates, node model.
//! No SQLite, no Tauri — see docs/chronos_system_design.md SD-2.3.

pub mod edtf;
pub mod frontmatter;
pub mod model;
pub mod problem;
pub mod slug;
pub mod validate;
pub mod vault;

pub use edtf::{days_from_epoch, parse_input, DateInput, Edtf, EdtfError, Precision};
pub use frontmatter::{parse_node, serialize_node, ParseOutcome};
pub use model::{
    Claim, ClaimStatus, Concept, Confidence, Document, Entity, EntityType, Event, EventDate,
    Extras, Kind, Link, Node, Relation,
};
pub use problem::{Problem, ProblemCode, Severity};
pub use slug::{dedupe, slugify};
pub use vault::{ScanEntry, Vault, VaultConfig};
```

- [ ] **Step 2: Full check**

Run: `cargo fmt && cargo clippy -p chronos-core --all-targets -- -D warnings && cargo test -p chronos-core`
Expected: fmt clean, clippy zero warnings, all tests pass. Fix any clippy findings (typical: needless borrows, `&String` params) before proceeding.

- [ ] **Step 3: Record the D3 decision change** in `docs/chronos_system_design.md`:

In the SD-3 table, replace the D3 row's Decision/Rationale cells with:

| D3 | EDTF | **Hand-rolled subset parser** in `chronos-core::edtf` (fallback exercised 2026-06-11) | docs.rs review showed `edtf` crate's negative-year syntax (`Y-12000`) doesn't match the §6 `-2599` form and its API doesn't expose our span/precision model | `edtf` crate (original D3 choice; revisit only if the subset grows beyond §6) |

In SD-14, replace item 2 with:

```markdown
2. **`edtf` crate coverage** — RESOLVED 2026-06-11: hand-rolled parser shipped in
   `chronos-core::edtf` (see D3); the crate's negative-year syntax didn't match §6.
```

- [ ] **Step 4: Add Commands section to `CLAUDE.md`** (after the "Repository State" section; also update its first paragraph to say the workspace + core crate exist now):

```markdown
## Commands

- `cargo test -p chronos-core` — run the domain crate suite
- `cargo test -p chronos-core edtf` — run one module's tests (filter by module name)
- `cargo clippy -p chronos-core --all-targets -- -D warnings` — lint (warnings are errors)
- `cargo fmt` — format
```

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "chore(core): re-exports, lints, doc truth for D3"
```

---

## Verification (end-to-end)

1. `cargo test -p chronos-core` — entire suite green (~45 tests incl. proptests).
2. `cargo clippy -p chronos-core --all-targets -- -D warnings` — clean.
3. Manual smoke: `cargo doc -p chronos-core --no-deps` builds; skim the public API for anything leaking (`Raw*` structs must NOT be public).
4. Spec trace: SD-5.1→Task 8 (EventDate), SD-5.2→Tasks 9–11, SD-5.3→Tasks 3–7, SD-5.4→Tasks 10+12, SD-5.5→Tasks 14–15, SD-5.6→Task 13 (slugify; rename refactor is plan 2, it needs the index).
5. `git log --oneline` — ~15 commits, each green at its point in history.

## Explicitly deferred to plan 2/3 (do not implement here)

- SQLite anything (`chronos-index`), including cross-file validation: `E_LINK_DANGLING`, `E_DUP_DIRECTION`, `E_SLUG_DUP`, full `Relation::allowed` endpoint checks, `W_ASSET_MISSING` sweep.
- Rename refactoring pipeline (SD-5.6) — requires the index's inbound-reference query.
- The SD-5.5 write mutex — it guards command-level operations and lives in the Tauri app state (plan 3); core functions stay mutex-free.
- Tauri shell, commands, specta bindings, React anything.
- File watcher, lenses, synthetic vault generator.
