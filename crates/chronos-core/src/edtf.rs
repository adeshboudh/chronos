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

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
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

        // Decade: "194X" — exactly 3 digits then 'X'. No negative, no sub-parts.
        if s.len() == 4 && s.ends_with('X') && all_digits(&s[..3]) {
            let decade_start: i32 = s[..3].parse().map_err(|_| malformed())?;
            let year_start = decade_start * 10;
            let year_end = year_start + 9;
            return Ok(Edtf {
                raw: trimmed.to_string(),
                year: year_start,
                month: None,
                day: None,
                precision: Precision::Decade,
                circa,
                span_start: days_from_epoch(year_start, 1, 1),
                span_end: days_from_epoch(year_end, 12, 31),
            });
        }

        // Century: "19XX" — exactly 2 digits then "XX". No negative, no sub-parts.
        if s.len() == 4 && s.ends_with("XX") && all_digits(&s[..2]) {
            let century_start: i32 = s[..2].parse().map_err(|_| malformed())?;
            let year_start = century_start * 100;
            let year_end = year_start + 99;
            return Ok(Edtf {
                raw: trimmed.to_string(),
                year: year_start,
                month: None,
                day: None,
                precision: Precision::Century,
                circa,
                span_start: days_from_epoch(year_start, 1, 1),
                span_end: days_from_epoch(year_end, 12, 31),
            });
        }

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
        if let Some(m) = month
            && !(1..=12).contains(&m)
        {
            return Err(malformed());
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

pub(crate) const MONTHS: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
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

/// `Edtf` serializes as its raw EDTF string and deserializes by parsing.
impl Serialize for Edtf {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&self.raw)
    }
}

impl<'de> Deserialize<'de> for Edtf {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        let s = String::deserialize(d)?;
        Edtf::parse(&s).map_err(serde::de::Error::custom)
    }
}

/// Specta sees `Edtf` as a plain `String` on the TypeScript boundary (the raw
/// EDTF token, e.g. `"1947-08-15"` or `"194X~"`). Private fields make derive
/// impractical; this manual impl is the canonical solution (SD-A1).
impl specta::Type for Edtf {
    fn inline(
        type_map: &mut specta::TypeCollection,
        generics: specta::Generics,
    ) -> specta::datatype::DataType {
        <String as specta::Type>::inline(type_map, generics)
    }

    fn reference(
        type_map: &mut specta::TypeCollection,
        generics: &[specta::datatype::DataType],
    ) -> specta::datatype::reference::Reference {
        <String as specta::Type>::reference(type_map, generics)
    }
}

/// A user-entered date: a point or a range (open end = ongoing).
#[derive(Debug, Clone, PartialEq, Eq, specta::Type)]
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
            let full = full_month(m);
            t == m.to_ascii_lowercase() || full.starts_with(&t[..])
        })
        .map(|i| i as u32 + 1)
}

fn full_month(short: &str) -> &'static str {
    match short {
        "Jan" => "january",
        "Feb" => "february",
        "Mar" => "march",
        "Apr" => "april",
        "May" => "may",
        "Jun" => "june",
        "Jul" => "july",
        "Aug" => "august",
        "Sep" => "september",
        "Oct" => "october",
        "Nov" => "november",
        "Dec" => "december",
        _ => unreachable!(),
    }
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
    if let Some(stripped) = s.strip_suffix('s')
        && stripped.len() == 4
        && all_digits(stripped)
    {
        let canonical = if stripped.ends_with("00") {
            format!("{}XX", &stripped[..2])
        } else {
            format!("{}X", &stripped[..3])
        };
        return with_circa(canonical, circa);
    }

    // "<year> AD" / "<year> CE"
    let s2 = ["ad", "ce"]
        .iter()
        .find_map(|suf| {
            let l = s.to_ascii_lowercase();
            l.strip_suffix(suf)
                .and_then(|stem| stem.ends_with(' ').then(|| s[..stem.len()].trim()))
        })
        .unwrap_or(s);
    if all_digits(s2) && s2 != s {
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

fn all_digits(s: &str) -> bool {
    !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit())
}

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
        assert_eq!(e.span_start(), 7_851); // 1991-07-01
        assert_eq!(e.span_end(), 7_881); // 1991-07-31
    }

    #[test]
    fn parse_year_spans_whole_year() {
        let e = Edtf::parse("1962").unwrap();
        assert_eq!(e.precision(), Precision::Year);
        assert_eq!(e.span_start(), -2_922); // 1962-01-01
        assert_eq!(e.span_end(), -2_558); // 1962-12-31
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
        for bad in [
            "",
            "  ",
            "62",
            "19620",
            "1962-13",
            "1962-00",
            "1962-02-30",
            "1900-02-29",
            "15-08-1947",
            "1962-1",
            "abcd",
            "1962-07-1",
        ] {
            assert!(Edtf::parse(bad).is_err(), "should reject {bad:?}");
        }
    }

    #[test]
    fn leap_day_valid_only_in_leap_years() {
        assert!(Edtf::parse("2024-02-29").is_ok());
        assert!(Edtf::parse("2023-02-29").is_err());
    }

    #[test]
    fn parse_decade() {
        let e = Edtf::parse("194X").unwrap();
        assert_eq!(e.precision(), Precision::Decade);
        assert_eq!(e.span_start(), -10_958); // 1940-01-01
        assert_eq!(e.span_end(), -7_306); // 1949-12-31
    }

    #[test]
    fn parse_century() {
        let e = Edtf::parse("19XX").unwrap();
        assert_eq!(e.precision(), Precision::Century);
        assert_eq!(e.span_start(), -25_567); // 1900-01-01
        assert_eq!(e.span_end(), 10_956); // 1999-12-31
    }

    #[test]
    fn parse_circa() {
        let e = Edtf::parse("1947-08~").unwrap();
        assert!(e.circa());
        assert_eq!(e.precision(), Precision::Month);
        assert_eq!(e.raw(), "1947-08~");

        assert!(Edtf::parse("194X~").unwrap().circa());
        assert!(!Edtf::parse("194X").unwrap().circa());
    }

    #[test]
    fn rejects_bad_unspecified() {
        for bad in ["19X", "1XXX", "XXXX", "194X-05", "-194X"] {
            assert!(Edtf::parse(bad).is_err(), "should reject {bad:?}");
        }
    }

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
        assert_eq!(point("1900s").raw(), "19XX");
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
        for open in [
            "2022-02-24/..",
            "2022-02-24 - ongoing",
            "24 Feb 2022 – present",
        ] {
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
                3 => format!("{}X", y / 10),
                _ => format!("{}XX", y / 100),
            };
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
