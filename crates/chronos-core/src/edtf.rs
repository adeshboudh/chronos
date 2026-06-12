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
