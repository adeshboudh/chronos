//! Pure generation of a synthetic vault. Builds `chronos_core::Node` values;
//! the caller serializes + writes them.

use crate::rng::Rng;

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
            if year >= 100 && year <= 9999 {
                format!("{:03}X", year / 10)
            } else {
                yf // fallback to plain year for BCE or out-of-range
            }
        }
        87..=90 => {
            // Century: parser requires exactly 2 digits then "XX" = 4 chars total, e.g. "19XX".
            // Only emit for years 100..=9999 to guarantee exactly 2-digit century prefix.
            if year >= 100 && year <= 9999 {
                format!("{:02}XX", year / 100)
            } else {
                yf // fallback for BCE or out-of-range
            }
        }
        91..=94 => format!("{yf}~"),  // circa (Edtf::parse uses suffix '~')
        95..=98 => {
            // closed range of 1..=10 years
            let end = (year + r.range_i64(1, 10)).min(hi);
            format!("{}/{}", yf, fmt_year(end))
        }
        _ => format!("{yf}/.."), // open / ongoing range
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
        assert!(saw_bce, "BCE-enabled generation never produced a negative year");
    }
}
