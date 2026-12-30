use chrono::{DateTime, Datelike, SecondsFormat, Utc};

const MAX_JS_DATE_MILLIS: f64 = 8_640_000_000_000_000.0;
const FIRST_EXTENDED_YEAR_MILLIS: i64 = 253_402_300_800_000;
const GREGORIAN_CYCLE_MILLIS: i64 = 146_097 * 86_400_000;
const YEAR_2000_MILLIS: i64 = 946_684_800_000;

pub(crate) fn positive_millis_iso(millis: f64) -> Option<String> {
    if !millis.is_finite() || !(0.0..=MAX_JS_DATE_MILLIS).contains(&millis) {
        return None;
    }
    let millis = millis as i64;
    if millis < FIRST_EXTENDED_YEAR_MILLIS {
        return Some(
            DateTime::<Utc>::from_timestamp_millis(millis)?
                .to_rfc3339_opts(SecondsFormat::Millis, true),
        );
    }
    // Gregorian cycles preserve valid JavaScript dates beyond chrono's year range.
    let cycles = (millis - YEAR_2000_MILLIS).div_euclid(GREGORIAN_CYCLE_MILLIS);
    let date = DateTime::<Utc>::from_timestamp_millis(millis - cycles * GREGORIAN_CYCLE_MILLIS)?;
    Some(format!(
        "+{:06}{}",
        i64::from(date.year()) + cycles * 400,
        date.format("-%m-%dT%H:%M:%S%.3fZ")
    ))
}
