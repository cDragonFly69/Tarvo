use jiff::civil::Date;
use jiff::tz::TimeZone;
use jiff::{Span, Timestamp};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap};

pub const AUTOMATION_CRON_EXPRESSION_MAX_BYTES: usize = 2 * 1024;
pub const MAX_AUTOMATION_RUNS_PER_EVAL: usize = 4096;
pub const MAX_WORK_HOUR_WINDOWS: usize = 128;
pub const MAX_AUTOMATION_EVENT_TRIGGERS_EVAL: usize = 256;
pub const MAX_RUN_EVENT_KEYS_EVAL: usize = 512;

pub const MINUTE_MS: i64 = 60_000;
pub const DAY_MS: i64 = 24 * 60 * MINUTE_MS;
pub const WAIT_EXPIRY_MS: i64 = 30 * DAY_MS;
pub const WAIT_MAX_DEADLINE_MS: i64 = WAIT_EXPIRY_MS * 12;
pub const LATE_START_TOLERANCE_MS: i64 = 2 * MINUTE_MS;

const MINUTES_PER_DAY: i32 = 24 * 60;
// Valid cron expressions like Feb 29 can have an 8-year gap across non-leap centuries.
const CRON_SCAN_DAYS: i32 = 9 * 366;
const CRON_SCAN_MINUTES: i64 = (CRON_SCAN_DAYS as i64) * 24 * 60;
const WORK_HOURS_SCAN_DAYS: i32 = 8;

const DAY_CODES: [&str; 7] = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BotWorkHourWindow {
    #[serde(rename = "startMinute")]
    pub start_minute: i32,
    #[serde(rename = "endMinute")]
    pub end_minute: i32,
    pub weekdays: Vec<u8>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BotWorkHours {
    #[serde(rename = "timeZone", skip_serializing_if = "Option::is_none")]
    pub time_zone: Option<String>,
    pub windows: Vec<BotWorkHourWindow>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BotWorkHoursInput {
    #[serde(rename = "workHours", default)]
    pub work_hours: Option<BotWorkHours>,
    pub trigger: String,
    pub now: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BotWorkHoursEvaluation {
    #[serde(rename = "workingNow")]
    pub working_now: bool,
    pub allowed: bool,
    #[serde(rename = "holdErrorCode", skip_serializing_if = "Option::is_none")]
    pub hold_error_code: Option<String>,
    #[serde(rename = "nextAvailableAt", skip_serializing_if = "Option::is_none")]
    pub next_available_at: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AutomationOnceSpec {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub by: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AutomationRunSummary {
    pub id: String,
    pub status: String,
    pub trigger: String,
    #[serde(rename = "errorCode", default)]
    pub error_code: Option<String>,
    #[serde(rename = "eventKey", default)]
    pub event_key: Option<String>,
    #[serde(rename = "eventOccurredAt", default)]
    pub event_occurred_at: Option<i64>,
    #[serde(rename = "eventKeys", default)]
    pub event_keys: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DueRunWindowInput {
    pub enabled: bool,
    #[serde(rename = "createdAt")]
    pub created_at: i64,
    #[serde(rename = "nextRunAt")]
    pub next_run_at: i64,
    pub dtstart: i64,
    pub rrule: String,
    #[serde(default)]
    pub timezone: Option<String>,
    #[serde(rename = "missedRunGraceMinutes")]
    pub missed_run_grace_minutes: i64,
    #[serde(default)]
    pub once: Option<AutomationOnceSpec>,
    #[serde(default)]
    pub runs: Vec<AutomationRunSummary>,
    pub now: i64,
    #[serde(rename = "wakeGateDelayMs", default)]
    pub wake_gate_delay_ms: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DueRunAction {
    SkipDisabled,
    RemoveFinishedWait,
    NotDue,
    OnceAlreadyClaimed,
    OnceExpire,
    OnceRunDeadline,
    ScheduledAdvanceOnly,
    ScheduledMissed,
    ScheduledRun,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DueRunWindowDecision {
    #[serde(rename = "removeFinishedWait")]
    pub remove_finished_wait: bool,
    pub due: bool,
    pub action: DueRunAction,
    #[serde(rename = "dueAt", skip_serializing_if = "Option::is_none")]
    pub due_at: Option<i64>,
    #[serde(rename = "scheduledFor", skip_serializing_if = "Option::is_none")]
    pub scheduled_for: Option<i64>,
    #[serde(rename = "nextRunAt", skip_serializing_if = "Option::is_none")]
    pub next_run_at: Option<i64>,
    #[serde(rename = "missedBeyondGrace")]
    pub missed_beyond_grace: bool,
    #[serde(rename = "deferredRunIds")]
    pub deferred_run_ids: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AutomationTriggerRule {
    pub id: String,
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default)]
    pub event: Option<String>,
    #[serde(rename = "in", default)]
    pub places: Option<Vec<String>>,
    #[serde(rename = "textContains", default)]
    pub text_contains: Option<String>,
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default)]
    pub run: Option<String>,
    #[serde(default)]
    pub subject: Option<String>,
    #[serde(default)]
    pub from: Option<Vec<String>>,
    #[serde(rename = "onOwnerMessage", default)]
    pub on_owner_message: Option<bool>,
    #[serde(rename = "fromOwner", default)]
    pub from_owner: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AutomationEventCandidate {
    #[serde(rename = "triggerId")]
    pub trigger_id: String,
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default)]
    pub event: Option<String>,
    pub key: String,
    #[serde(default)]
    pub subject: Option<String>,
    #[serde(rename = "occurredAt")]
    pub occurred_at: i64,
    #[serde(rename = "actorId", default)]
    pub actor_id: Option<String>,
    #[serde(rename = "fromOwner", default)]
    pub from_owner: Option<bool>,
    #[serde(default)]
    pub place: Option<String>,
    #[serde(default)]
    pub text: Option<String>,
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default)]
    pub run: Option<String>,
    #[serde(rename = "onOwnerMessage", default)]
    pub on_owner_message: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EventTriggerEvalInput {
    pub enabled: bool,
    #[serde(rename = "createdAt")]
    pub created_at: i64,
    #[serde(rename = "missedRunGraceMinutes")]
    pub missed_run_grace_minutes: i64,
    #[serde(rename = "hasOnce", default)]
    pub has_once: bool,
    #[serde(default)]
    pub triggers: Vec<AutomationTriggerRule>,
    pub event: AutomationEventCandidate,
    #[serde(default)]
    pub runs: Vec<AutomationRunSummary>,
    pub now: i64,
    #[serde(rename = "matchFilters", default)]
    pub match_filters: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EventTriggerDecision {
    IgnoreNotTaking,
    IgnoreFilterMismatch,
    IgnoreOnceClaimed,
    DedupedExistingRun,
    MissedBeyondGrace,
    Admit,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EventTriggerEvaluation {
    #[serde(rename = "takesAutomation")]
    pub takes_automation: bool,
    #[serde(rename = "filterMatched")]
    pub filter_matched: bool,
    #[serde(rename = "onceClaimed")]
    pub once_claimed: bool,
    #[serde(rename = "duplicateRunId", skip_serializing_if = "Option::is_none")]
    pub duplicate_run_id: Option<String>,
    #[serde(rename = "missedBeyondGrace")]
    pub missed_beyond_grace: bool,
    pub decision: EventTriggerDecision,
    #[serde(rename = "latestEventRunId", skip_serializing_if = "Option::is_none")]
    pub latest_event_run_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum ParsedSchedule {
    Rrule(ParsedRrule),
    Cron(ParsedCron),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum RruleFreq {
    Hourly,
    Daily,
    Weekly,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct ParsedRrule {
    freq: RruleFreq,
    by_day: Vec<u8>,
    by_hour: i8,
    by_minute: i8,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct ParsedCron {
    minutes: BTreeSet<u8>,
    hours: BTreeSet<u8>,
    days_of_month: BTreeSet<u8>,
    months: BTreeSet<u8>,
    days_of_week: BTreeSet<u8>,
    day_of_month_restricted: bool,
    day_of_week_restricted: bool,
    fixed_time: bool,
}

/// JS-aligned whitespace check (BUG-006: does NOT trim U+0085 NEL).
pub fn is_js_whitespace(ch: char) -> bool {
    matches!(
        ch,
        '\u{0009}'
            | '\u{000A}'
            | '\u{000B}'
            | '\u{000C}'
            | '\u{000D}'
            | '\u{0020}'
            | '\u{00A0}'
            | '\u{1680}'
            | '\u{2000}'..='\u{200A}'
            | '\u{2028}'
            | '\u{2029}'
            | '\u{202F}'
            | '\u{205F}'
            | '\u{3000}'
            | '\u{FEFF}'
    )
}

fn trim_js(s: &str) -> &str {
    s.trim_matches(is_js_whitespace)
}

fn resolve_time_zone_strict(time_zone: Option<&str>) -> Result<TimeZone, String> {
    match time_zone {
        None => Ok(TimeZone::system()),
        Some(raw) => {
            if raw.is_empty() {
                return Err(format!(
                    "Unknown time zone {:?}; use an IANA name like America/New_York.",
                    raw
                ));
            }
            if raw.eq_ignore_ascii_case("UTC")
                || raw.eq_ignore_ascii_case("Etc/UTC")
                || raw.eq_ignore_ascii_case("GMT")
                || raw.eq_ignore_ascii_case("Etc/GMT")
            {
                return Ok(TimeZone::UTC);
            }
            TimeZone::get(raw).map_err(|_| {
                format!(
                    "Unknown time zone {:?}; use an IANA name like America/New_York.",
                    raw
                )
            })
        }
    }
}

/// Schedule calendar falls back to host system timezone if zone is absent or unknown,
/// matching `automationScheduleCalendar` in TS.
fn resolve_schedule_time_zone(time_zone: Option<&str>) -> TimeZone {
    match time_zone {
        None | Some("") => TimeZone::system(),
        Some(raw) => {
            if raw.eq_ignore_ascii_case("UTC")
                || raw.eq_ignore_ascii_case("Etc/UTC")
                || raw.eq_ignore_ascii_case("GMT")
                || raw.eq_ignore_ascii_case("Etc/GMT")
            {
                return TimeZone::UTC;
            }
            TimeZone::get(raw).unwrap_or_else(|_| TimeZone::system())
        }
    }
}

fn floor_to_minute(timestamp_ms: i64) -> i64 {
    timestamp_ms.div_euclid(MINUTE_MS) * MINUTE_MS
}

fn instant_of_date_time(tz: &TimeZone, date: Date, hour: i8, minute: i8) -> Option<i64> {
    let dt = date.at(hour, minute, 0, 0);
    tz.to_ambiguous_zoned_datetime(dt)
        .compatible()
        .ok()
        .map(|z| z.timestamp().as_millisecond())
}

fn parse_cron_integer(value: &str, strict_input: bool) -> Option<i64> {
    if value.is_empty() {
        return None;
    }
    if strict_input {
        if !value.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        return value.parse::<i64>().ok();
    }
    let trimmed = trim_js(value);
    if trimmed.is_empty() {
        return None;
    }
    if let Some(hex) = trimmed
        .strip_prefix("0x")
        .or_else(|| trimmed.strip_prefix("0X"))
    {
        return i64::from_str_radix(hex, 16).ok();
    }
    trimmed.parse::<i64>().ok()
}

fn month_name_value(upper: &str) -> Option<i64> {
    match upper {
        "JAN" => Some(1),
        "FEB" => Some(2),
        "MAR" => Some(3),
        "APR" => Some(4),
        "MAY" => Some(5),
        "JUN" => Some(6),
        "JUL" => Some(7),
        "AUG" => Some(8),
        "SEP" => Some(9),
        "OCT" => Some(10),
        "NOV" => Some(11),
        "DEC" => Some(12),
        _ => None,
    }
}

fn day_name_value(upper: &str) -> Option<i64> {
    match upper {
        "SU" | "SUN" => Some(0),
        "MO" | "MON" => Some(1),
        "TU" | "TUE" => Some(2),
        "WE" | "WED" => Some(3),
        "TH" | "THU" => Some(4),
        "FR" | "FRI" => Some(5),
        "SA" | "SAT" => Some(6),
        _ => None,
    }
}

#[derive(Clone, Copy)]
enum CronNameTable {
    None,
    Month,
    Day,
}

fn parse_cron_number(
    value: &str,
    names: CronNameTable,
    field: &str,
    strict_input: bool,
) -> Result<i64, String> {
    let upper = value.to_ascii_uppercase();
    let named = match names {
        CronNameTable::None => None,
        CronNameTable::Month => month_name_value(&upper),
        CronNameTable::Day => day_name_value(&upper),
    };
    named
        .or_else(|| parse_cron_integer(&upper, strict_input))
        .ok_or_else(|| format!("Invalid cron {field}."))
}

#[derive(Clone, Copy)]
struct CronFieldSpec {
    min: i64,
    max: i64,
    field: &'static str,
    names: CronNameTable,
    normalize_sunday_seven: bool,
    distinct_value_count: Option<i64>,
    strict_input: bool,
}

fn parse_cron_field(value: &str, spec: CronFieldSpec) -> Result<BTreeSet<u8>, String> {
    let CronFieldSpec {
        min,
        max,
        field,
        names,
        normalize_sunday_seven,
        distinct_value_count,
        strict_input,
    } = spec;
    let mut result = BTreeSet::new();
    for raw_part in value.split(',') {
        let part = trim_js(raw_part);
        if part.is_empty() {
            return Err(format!("Invalid cron {field}."));
        }
        let step_parts: Vec<&str> = part.split('/').collect();
        if step_parts.len() > 2 {
            return Err(format!("Invalid cron {field}."));
        }
        let range_part = step_parts[0];
        let step_part = step_parts.get(1).copied();
        if range_part.is_empty() {
            return Err(format!("Invalid cron {field}."));
        }
        let step = match step_part {
            None => 1,
            Some(sp) => parse_cron_integer(sp, strict_input)
                .ok_or_else(|| format!("Invalid cron {field}."))?,
        };
        if step < 1 {
            return Err(format!("Invalid cron {field}."));
        }
        let domain_size = distinct_value_count.unwrap_or(max - min + 1);
        if strict_input && step > domain_size {
            return Err(format!(
                "Cron {field} step must be between 1 and {domain_size}."
            ));
        }

        let (start, end) = if range_part == "*" {
            (min, max)
        } else if range_part.contains('-') {
            let range_parts: Vec<&str> = range_part.split('-').collect();
            if range_parts.len() != 2 || range_parts[0].is_empty() || range_parts[1].is_empty() {
                return Err(format!("Invalid cron {field}."));
            }
            let s = parse_cron_number(range_parts[0], names, field, strict_input)?;
            let e = parse_cron_number(range_parts[1], names, field, strict_input)?;
            (s, e)
        } else {
            let s = parse_cron_number(range_part, names, field, strict_input)?;
            // `N/step` is open-ended `N-max/step`; bare `N` is itself only.
            let e = if step_part.is_none() { s } else { max };
            (s, e)
        };

        let normalize = |v: i64| -> i64 {
            if normalize_sunday_seven && v == 7 {
                0
            } else {
                v
            }
        };
        let norm_start = normalize(start);
        let norm_end = normalize(end);
        if start < min
            || start > max
            || end < min
            || end > max
            || norm_start < min
            || norm_start > max
            || norm_end < min
            || norm_end > max
            || start > end
        {
            return Err(format!("Invalid cron {field}."));
        }
        let mut v = start;
        while v <= end {
            result.insert(normalize(v) as u8);
            match v.checked_add(step) {
                Some(next) => v = next,
                None => break,
            }
        }
    }
    if result.is_empty() {
        return Err(format!("Invalid cron {field}."));
    }
    Ok(result)
}

fn is_cron_field_restricted(field: &str) -> bool {
    !field
        .split(',')
        .any(|term| term.split('/').next().map(trim_js) == Some("*"))
}

fn parse_cron_expression(expression: &str, strict_input: bool) -> Result<ParsedCron, String> {
    if expression.len() > AUTOMATION_CRON_EXPRESSION_MAX_BYTES {
        return Err("Cron schedule is too long.".to_string());
    }
    let parts: Vec<&str> = trim_js(expression)
        .split(is_js_whitespace)
        .filter(|s| !s.is_empty())
        .collect();
    if parts.len() != 5 {
        return Err("Cron schedule must have five fields.".to_string());
    }
    let (minute, hour, dom, month, dow) = (parts[0], parts[1], parts[2], parts[3], parts[4]);
    Ok(ParsedCron {
        minutes: parse_cron_field(
            minute,
            CronFieldSpec {
                min: 0,
                max: 59,
                field: "minute",
                names: CronNameTable::None,
                normalize_sunday_seven: false,
                distinct_value_count: None,
                strict_input,
            },
        )?,
        hours: parse_cron_field(
            hour,
            CronFieldSpec {
                min: 0,
                max: 23,
                field: "hour",
                names: CronNameTable::None,
                normalize_sunday_seven: false,
                distinct_value_count: None,
                strict_input,
            },
        )?,
        days_of_month: parse_cron_field(
            dom,
            CronFieldSpec {
                min: 1,
                max: 31,
                field: "day of month",
                names: CronNameTable::None,
                normalize_sunday_seven: false,
                distinct_value_count: None,
                strict_input,
            },
        )?,
        months: parse_cron_field(
            month,
            CronFieldSpec {
                min: 1,
                max: 12,
                field: "month",
                names: CronNameTable::Month,
                normalize_sunday_seven: false,
                distinct_value_count: None,
                strict_input,
            },
        )?,
        days_of_week: parse_cron_field(
            dow,
            CronFieldSpec {
                min: 0,
                max: 7,
                field: "day of week",
                names: CronNameTable::Day,
                normalize_sunday_seven: true,
                distinct_value_count: Some(7),
                strict_input,
            },
        )?,
        day_of_month_restricted: is_cron_field_restricted(dom),
        day_of_week_restricted: is_cron_field_restricted(dow),
        fixed_time: is_cron_field_restricted(minute) && is_cron_field_restricted(hour),
    })
}

fn parse_rrule(rrule: &str) -> Result<ParsedRrule, String> {
    if rrule.len() > AUTOMATION_CRON_EXPRESSION_MAX_BYTES {
        return Err("Automation recurrence is too long.".to_string());
    }
    let mut entries: HashMap<String, String> = HashMap::new();
    for part in rrule.split(';') {
        if part.is_empty() {
            continue;
        }
        let mut split = part.split('=');
        let key = split.next().unwrap_or("");
        let value = split.next().unwrap_or("");
        if !key.is_empty() && !value.is_empty() {
            entries.insert(key.to_ascii_uppercase(), value.to_string());
        }
    }
    let freq = match entries.get("FREQ").map(|s| s.as_str()) {
        Some("HOURLY") => RruleFreq::Hourly,
        Some("DAILY") => RruleFreq::Daily,
        Some("WEEKLY") => RruleFreq::Weekly,
        _ => return Err("Unsupported automation recurrence.".to_string()),
    };
    let by_hour_raw = entries.get("BYHOUR").map(|s| s.as_str()).unwrap_or("9");
    let by_minute_raw = entries.get("BYMINUTE").map(|s| s.as_str()).unwrap_or("0");
    let by_hour = parse_cron_integer(by_hour_raw, false)
        .filter(|&v| (0..=23).contains(&v))
        .ok_or_else(|| "Invalid recurrence hour.".to_string())? as i8;
    let by_minute = parse_cron_integer(by_minute_raw, false)
        .filter(|&v| (0..=59).contains(&v))
        .ok_or_else(|| "Invalid recurrence minute.".to_string())? as i8;

    let mut by_day: Vec<u8> = Vec::new();
    if let Some(raw_days) = entries.get("BYDAY") {
        for day in raw_days.split(',').filter(|s| !s.is_empty()) {
            match DAY_CODES.iter().position(|&code| code == day) {
                Some(idx) => by_day.push(idx as u8),
                None if freq == RruleFreq::Weekly => {
                    return Err("Invalid recurrence day.".to_string());
                }
                None => {}
            }
        }
    }
    if freq == RruleFreq::Weekly && by_day.is_empty() {
        return Err("Invalid recurrence day.".to_string());
    }

    Ok(ParsedRrule {
        freq,
        by_day,
        by_hour,
        by_minute,
    })
}

fn parse_schedule(schedule: &str) -> Result<ParsedSchedule, String> {
    let trimmed = trim_js(schedule);
    if trimmed.to_ascii_uppercase().starts_with("FREQ=") {
        return parse_rrule(trimmed).map(ParsedSchedule::Rrule);
    }
    parse_cron_expression(trimmed, false).map(ParsedSchedule::Cron)
}

fn cron_wall_date_matches(rule: &ParsedCron, date: Date) -> bool {
    let month = date.month() as u8;
    if !rule.months.contains(&month) {
        return false;
    }
    let dom = date.day() as u8;
    let dow = date.weekday().to_sunday_zero_offset() as u8;
    let dom_match = rule.days_of_month.contains(&dom);
    let dow_match = rule.days_of_week.contains(&dow);
    if rule.day_of_month_restricted && rule.day_of_week_restricted {
        dom_match || dow_match
    } else {
        dom_match && dow_match
    }
}

fn cron_matches_instant(rule: &ParsedCron, tz: &TimeZone, timestamp_ms: i64) -> bool {
    let Ok(ts) = Timestamp::from_millisecond(timestamp_ms) else {
        return false;
    };
    let dt = tz.to_datetime(ts);
    cron_wall_date_matches(rule, dt.date())
        && rule.hours.contains(&(dt.hour() as u8))
        && rule.minutes.contains(&(dt.minute() as u8))
}

fn hourly_matches_instant(rule: &ParsedRrule, tz: &TimeZone, timestamp_ms: i64) -> bool {
    let Ok(ts) = Timestamp::from_millisecond(timestamp_ms) else {
        return false;
    };
    tz.to_datetime(ts).minute() == rule.by_minute
}

fn times_on_day(rule: &ParsedSchedule, tz: &TimeZone, date: Date) -> Vec<i64> {
    match rule {
        ParsedSchedule::Rrule(rrule) => {
            if rrule.freq == RruleFreq::Weekly {
                let dow = date.weekday().to_sunday_zero_offset() as u8;
                if !rrule.by_day.contains(&dow) {
                    return Vec::new();
                }
            }
            instant_of_date_time(tz, date, rrule.by_hour, rrule.by_minute)
                .into_iter()
                .collect()
        }
        ParsedSchedule::Cron(cron) => {
            if !cron_wall_date_matches(cron, date) {
                return Vec::new();
            }
            let mut times = Vec::with_capacity(cron.hours.len() * cron.minutes.len());
            for &hour in &cron.hours {
                for &minute in &cron.minutes {
                    if let Some(ms) = instant_of_date_time(tz, date, hour as i8, minute as i8) {
                        times.push(ms);
                    }
                }
            }
            times
        }
    }
}

fn scan_day_candidates(
    rule: &ParsedSchedule,
    tz: &TimeZone,
    anchor_ms: i64,
    forward: bool,
    days: i32,
) -> Option<i64> {
    let ts = Timestamp::from_millisecond(anchor_ms).ok()?;
    let mut date = tz.to_datetime(ts).date();
    let step = if forward {
        Span::new().days(1)
    } else {
        Span::new().days(-1)
    };
    for _ in 0..days {
        let mut nearest: Option<i64> = None;
        for candidate in times_on_day(rule, tz, date) {
            let in_range = if forward {
                candidate > anchor_ms
            } else {
                candidate <= anchor_ms
            };
            if in_range {
                let better = match nearest {
                    None => true,
                    Some(prev) => {
                        if forward {
                            candidate < prev
                        } else {
                            candidate > prev
                        }
                    }
                };
                if better {
                    nearest = Some(candidate);
                }
            }
        }
        if nearest.is_some() {
            return nearest;
        }
        date = date.checked_add(step).ok()?;
    }
    None
}

fn next_matching_minute<F>(dtstart: i64, after: i64, matches: F) -> Result<i64, String>
where
    F: Fn(i64) -> bool,
{
    let mut candidate = floor_to_minute(dtstart.max(after));
    if candidate <= after || candidate < dtstart {
        candidate = candidate
            .checked_add(MINUTE_MS)
            .ok_or_else(|| "Unable to compute next automation run.".to_string())?;
    }
    for _ in 0..CRON_SCAN_MINUTES {
        if matches(candidate) {
            return Ok(candidate);
        }
        candidate = candidate
            .checked_add(MINUTE_MS)
            .ok_or_else(|| "Unable to compute next automation run.".to_string())?;
    }
    Err("Unable to compute next automation run.".to_string())
}

fn latest_matching_minute<F>(dtstart: i64, now: i64, matches: F) -> Option<i64>
where
    F: Fn(i64) -> bool,
{
    let mut candidate = floor_to_minute(now);
    for _ in 0..CRON_SCAN_MINUTES {
        if candidate < dtstart {
            break;
        }
        if matches(candidate) {
            return Some(candidate);
        }
        candidate = candidate.checked_sub(MINUTE_MS)?;
    }
    None
}

/// Pure schedule calculation: next occurrence strictly after `after` and >= `dtstart`.
pub fn next_automation_occurrence_after(
    rrule: &str,
    dtstart: i64,
    after: i64,
    timezone: Option<&str>,
) -> Result<i64, String> {
    let rule = parse_schedule(rrule)?;
    let tz = resolve_schedule_time_zone(timezone);
    match &rule {
        ParsedSchedule::Cron(cron) if !cron.fixed_time => {
            next_matching_minute(dtstart, after, |ts| cron_matches_instant(cron, &tz, ts))
        }
        ParsedSchedule::Rrule(rr) if rr.freq == RruleFreq::Hourly => {
            next_matching_minute(dtstart, after, |ts| hourly_matches_instant(rr, &tz, ts))
        }
        _ => {
            let anchor = dtstart.saturating_sub(1).max(after);
            scan_day_candidates(&rule, &tz, anchor, true, CRON_SCAN_DAYS)
                .ok_or_else(|| "Unable to compute next automation run.".to_string())
        }
    }
}

/// Pure schedule calculation: latest occurrence at or before `now` and >= `dtstart`.
pub fn latest_automation_occurrence_at_or_before(
    rrule: &str,
    dtstart: i64,
    now: i64,
    timezone: Option<&str>,
) -> Result<Option<i64>, String> {
    if now < dtstart {
        return Ok(None);
    }
    let rule = parse_schedule(rrule)?;
    let tz = resolve_schedule_time_zone(timezone);
    match &rule {
        ParsedSchedule::Cron(cron) if !cron.fixed_time => Ok(latest_matching_minute(
            dtstart,
            now,
            |ts| cron_matches_instant(cron, &tz, ts),
        )),
        ParsedSchedule::Rrule(rr) if rr.freq == RruleFreq::Hourly => Ok(latest_matching_minute(
            dtstart,
            now,
            |ts| hourly_matches_instant(rr, &tz, ts),
        )),
        _ => {
            let span_days = ((now - dtstart) + DAY_MS - 1).div_euclid(DAY_MS) + 2;
            let days = span_days.clamp(2, CRON_SCAN_DAYS as i64) as i32;
            let candidate = scan_day_candidates(&rule, &tz, now, false, days);
            Ok(candidate.filter(|&ts| ts >= dtstart))
        }
    }
}

pub fn once_due_at(once: Option<&AutomationOnceSpec>, created_at: i64) -> Option<i64> {
    let spec = once?;
    Some(spec.by.unwrap_or(created_at.saturating_add(WAIT_EXPIRY_MS)))
}

pub fn is_final_automation_run_status(status: &str) -> bool {
    matches!(
        status,
        "completed"
            | "dispatch_failed"
            | "skipped_precheck"
            | "skipped_missed"
            | "skipped_unavailable"
            | "skipped_needs_interactive_auth"
    )
}

fn claims_the_run(status: &str) -> bool {
    !status.starts_with("skipped_")
}

pub fn once_claimed(runs: &[AutomationRunSummary]) -> bool {
    runs.iter()
        .any(|run| run.trigger != "manual" && claims_the_run(&run.status))
}

pub fn once_run_finished(runs: &[AutomationRunSummary]) -> bool {
    let mut has_claimed = false;
    for run in runs {
        if run.trigger != "manual" && claims_the_run(&run.status) {
            has_claimed = true;
            if !is_final_automation_run_status(&run.status) {
                return false;
            }
        }
    }
    has_claimed
}

pub fn is_deferred_bot_automation_run(run: &AutomationRunSummary) -> bool {
    run.status == "pending"
        && run.trigger != "manual"
        && matches!(
            run.error_code.as_deref(),
            Some("botOutsideWorkHours") | Some("botChatBusy")
        )
}

pub fn missed_beyond_grace(
    missed_run_grace_minutes: i64,
    scheduled_for: i64,
    now: i64,
    wake_gate_delay_ms: i64,
) -> bool {
    let grace_ms = missed_run_grace_minutes.saturating_mul(MINUTE_MS);
    let late_ms = now
        .saturating_sub(wake_gate_delay_ms)
        .saturating_sub(scheduled_for);
    late_ms > grace_ms.saturating_add(LATE_START_TOLERANCE_MS)
}

/// Evaluates whether an automation is due on the current tick and what pure action to take.
pub fn evaluate_due_run_window(input: &DueRunWindowInput) -> Result<DueRunWindowDecision, String> {
    if input.runs.len() > MAX_AUTOMATION_RUNS_PER_EVAL {
        return Err(format!(
            "automation runs exceed limit of {MAX_AUTOMATION_RUNS_PER_EVAL}"
        ));
    }

    let deferred_run_ids: Vec<String> = input
        .runs
        .iter()
        .filter(|run| is_deferred_bot_automation_run(run))
        .map(|run| run.id.clone())
        .collect();

    if input.once.is_some() && once_run_finished(&input.runs) {
        return Ok(DueRunWindowDecision {
            remove_finished_wait: true,
            due: false,
            action: DueRunAction::RemoveFinishedWait,
            due_at: once_due_at(input.once.as_ref(), input.created_at),
            scheduled_for: None,
            next_run_at: None,
            missed_beyond_grace: false,
            deferred_run_ids,
        });
    }

    let due_at = once_due_at(input.once.as_ref(), input.created_at).unwrap_or(input.next_run_at);

    if !input.enabled {
        return Ok(DueRunWindowDecision {
            remove_finished_wait: false,
            due: false,
            action: DueRunAction::SkipDisabled,
            due_at: Some(due_at),
            scheduled_for: None,
            next_run_at: None,
            missed_beyond_grace: false,
            deferred_run_ids,
        });
    }

    if due_at > input.now {
        return Ok(DueRunWindowDecision {
            remove_finished_wait: false,
            due: false,
            action: DueRunAction::NotDue,
            due_at: Some(due_at),
            scheduled_for: None,
            next_run_at: None,
            missed_beyond_grace: false,
            deferred_run_ids,
        });
    }

    if let Some(once) = &input.once {
        if once_claimed(&input.runs) {
            return Ok(DueRunWindowDecision {
                remove_finished_wait: false,
                due: true,
                action: DueRunAction::OnceAlreadyClaimed,
                due_at: Some(due_at),
                scheduled_for: None,
                next_run_at: None,
                missed_beyond_grace: false,
                deferred_run_ids,
            });
        }
        if once.by.is_none() {
            return Ok(DueRunWindowDecision {
                remove_finished_wait: false,
                due: true,
                action: DueRunAction::OnceExpire,
                due_at: Some(due_at),
                scheduled_for: None,
                next_run_at: None,
                missed_beyond_grace: false,
                deferred_run_ids,
            });
        }
        return Ok(DueRunWindowDecision {
            remove_finished_wait: false,
            due: true,
            action: DueRunAction::OnceRunDeadline,
            due_at: Some(due_at),
            scheduled_for: Some(due_at),
            next_run_at: None,
            missed_beyond_grace: false,
            deferred_run_ids,
        });
    }

    let scheduled_for = latest_automation_occurrence_at_or_before(
        &input.rrule,
        input.dtstart,
        input.now,
        input.timezone.as_deref(),
    )?;
    let next_run_at = next_automation_occurrence_after(
        &input.rrule,
        input.dtstart,
        input.now,
        input.timezone.as_deref(),
    )
    .ok();

    let Some(scheduled_for) = scheduled_for else {
        return Ok(DueRunWindowDecision {
            remove_finished_wait: false,
            due: true,
            action: DueRunAction::ScheduledAdvanceOnly,
            due_at: Some(due_at),
            scheduled_for: None,
            next_run_at,
            missed_beyond_grace: false,
            deferred_run_ids,
        });
    };

    let missed = missed_beyond_grace(
        input.missed_run_grace_minutes,
        scheduled_for,
        input.now,
        input.wake_gate_delay_ms,
    );

    Ok(DueRunWindowDecision {
        remove_finished_wait: false,
        due: true,
        action: if missed {
            DueRunAction::ScheduledMissed
        } else {
            DueRunAction::ScheduledRun
        },
        due_at: Some(due_at),
        scheduled_for: Some(scheduled_for),
        next_run_at,
        missed_beyond_grace: missed,
        deferred_run_ids,
    })
}

fn validate_work_hours(wh: &BotWorkHours) -> Result<(), String> {
    if wh.windows.len() > MAX_WORK_HOUR_WINDOWS {
        return Err(format!(
            "workHours windows exceed limit of {MAX_WORK_HOUR_WINDOWS}"
        ));
    }
    for window in &wh.windows {
        if !(0..MINUTES_PER_DAY).contains(&window.start_minute) {
            return Err(format!("Invalid startMinute: {}", window.start_minute));
        }
        if !(0..MINUTES_PER_DAY).contains(&window.end_minute) {
            return Err(format!("Invalid endMinute: {}", window.end_minute));
        }
        if window.weekdays.is_empty() || window.weekdays.len() > 7 {
            return Err("workHours window must specify 1 to 7 weekdays.".to_string());
        }
        for &day in &window.weekdays {
            if !(1..=7).contains(&day) {
                return Err(format!("Invalid weekday: {day}"));
            }
        }
    }
    Ok(())
}

fn window_matches_wall(window: &BotWorkHourWindow, weekday_1_to_7: u8, minute: i32) -> bool {
    let prev_weekday = if weekday_1_to_7 == 1 {
        7
    } else {
        weekday_1_to_7 - 1
    };
    let start = window.start_minute;
    let end = window.end_minute;
    if start == end {
        window.weekdays.contains(&weekday_1_to_7)
    } else if start < end {
        window.weekdays.contains(&weekday_1_to_7) && minute >= start && minute < end
    } else if minute >= start {
        window.weekdays.contains(&weekday_1_to_7)
    } else {
        minute < end && window.weekdays.contains(&prev_weekday)
    }
}

fn next_work_window_opening(
    windows: &[BotWorkHourWindow],
    tz: &TimeZone,
    now_ms: i64,
) -> Option<i64> {
    let ts = Timestamp::from_millisecond(now_ms).ok()?;
    let mut date = tz.to_datetime(ts).date();
    let mut earliest: Option<i64> = None;

    for _ in 0..WORK_HOURS_SCAN_DAYS {
        let weekday = date.weekday().to_sunday_one_offset() as u8;
        for window in windows {
            if !window.weekdays.contains(&weekday) {
                continue;
            }
            let open_minute = if window.start_minute == window.end_minute {
                0
            } else {
                window.start_minute
            };
            let hour = (open_minute / 60) as i8;
            let minute = (open_minute % 60) as i8;
            if let Some(candidate) = instant_of_date_time(tz, date, hour, minute)
                && candidate > now_ms
            {
                earliest = match earliest {
                    None => Some(candidate),
                    Some(prev) => Some(prev.min(candidate)),
                };
            }
        }
        if earliest.is_some() {
            return earliest;
        }
        date = date.tomorrow().ok()?;
    }
    None
}

/// Evaluates whether a bot is currently within working hours and computes the next runnable time.
pub fn evaluate_bot_work_hours(input: &BotWorkHoursInput) -> Result<BotWorkHoursEvaluation, String> {
    let Some(wh) = &input.work_hours else {
        return Ok(BotWorkHoursEvaluation {
            working_now: true,
            allowed: true,
            hold_error_code: None,
            next_available_at: Some(input.now),
        });
    };

    validate_work_hours(wh)?;
    let tz = resolve_time_zone_strict(wh.time_zone.as_deref())?;

    if wh.windows.is_empty() {
        return Ok(BotWorkHoursEvaluation {
            working_now: true,
            allowed: true,
            hold_error_code: None,
            next_available_at: Some(input.now),
        });
    }

    let ts = Timestamp::from_millisecond(input.now)
        .map_err(|_| format!("Invalid timestamp: {}", input.now))?;
    let dt = tz.to_datetime(ts);
    let weekday = dt.weekday().to_sunday_one_offset() as u8;
    let minute = (dt.hour() as i32) * 60 + (dt.minute() as i32);

    let working_now = wh
        .windows
        .iter()
        .any(|window| window_matches_wall(window, weekday, minute));

    let is_manual = input.trigger == "manual";
    let allowed = is_manual || working_now;
    let hold_error_code = if allowed {
        None
    } else {
        Some("botOutsideWorkHours".to_string())
    };
    let next_available_at = if working_now {
        Some(input.now)
    } else {
        next_work_window_opening(&wh.windows, &tz, input.now)
    };

    Ok(BotWorkHoursEvaluation {
        working_now,
        allowed,
        hold_error_code,
        next_available_at,
    })
}

fn run_has_event(run: &AutomationRunSummary, key: &str) -> bool {
    run.event_key.as_deref() == Some(key) || run.event_keys.iter().any(|k| k == key)
}

fn rule_matches_event_filters(
    rule: &AutomationTriggerRule,
    event: &AutomationEventCandidate,
) -> bool {
    if let (Some(rule_src), Some(ev_src)) = (&rule.source, &event.source)
        && rule_src != ev_src
    {
        return false;
    }
    if let (Some(rule_ev), Some(ev_kind)) = (&rule.event, &event.event)
        && rule_ev != ev_kind
    {
        return false;
    }
    if let Some(places) = &rule.places
        && !places.is_empty()
    {
        let Some(place) = event.place.as_deref() else {
            return false;
        };
        if !places.iter().any(|p| p == place) {
            return false;
        }
    }
    if let Some(needle) = &rule.text_contains
        && !needle.is_empty()
    {
        let Some(haystack) = event.text.as_deref() else {
            return false;
        };
        if !haystack
            .to_lowercase()
            .contains(&needle.to_lowercase())
        {
            return false;
        }
    }
    if let Some(expected_label) = &rule.label
        && !expected_label.is_empty()
    {
        let Some(actual_label) = event.label.as_deref() else {
            return false;
        };
        if !actual_label.eq_ignore_ascii_case(expected_label)
            && actual_label.to_lowercase() != expected_label.to_lowercase()
        {
            return false;
        }
    }
    if let Some(expected_run) = &rule.run
        && !expected_run.is_empty()
        && event.run.as_deref() != Some(expected_run.as_str())
    {
        return false;
    }
    if let Some(expected_subject) = &rule.subject
        && !expected_subject.is_empty()
        && event.subject.as_deref() != Some(expected_subject.as_str())
    {
        return false;
    }
    if rule.on_owner_message == Some(true) && event.on_owner_message != Some(true) {
        return false;
    }
    let from_list = rule.from.as_deref().unwrap_or(&[]);
    let allow_owner = rule.from_owner == Some(true);
    if !from_list.is_empty() || allow_owner {
        let matched_from = event
            .actor_id
            .as_deref()
            .is_some_and(|actor| from_list.iter().any(|allowed| allowed == actor));
        let matched_owner = allow_owner && event.from_owner == Some(true);
        if !matched_from && !matched_owner {
            return false;
        }
    }
    true
}

/// Evaluates event trigger admission, deduplication, once-claim, and grace window as a pure function.
pub fn evaluate_event_trigger(
    input: &EventTriggerEvalInput,
) -> Result<EventTriggerEvaluation, String> {
    if input.triggers.len() > MAX_AUTOMATION_EVENT_TRIGGERS_EVAL {
        return Err(format!(
            "automation triggers exceed limit of {MAX_AUTOMATION_EVENT_TRIGGERS_EVAL}"
        ));
    }
    if input.runs.len() > MAX_AUTOMATION_RUNS_PER_EVAL {
        return Err(format!(
            "automation runs exceed limit of {MAX_AUTOMATION_RUNS_PER_EVAL}"
        ));
    }
    for run in &input.runs {
        if run.event_keys.len() > MAX_RUN_EVENT_KEYS_EVAL {
            return Err(format!(
                "run eventKeys exceed limit of {MAX_RUN_EVENT_KEYS_EVAL}"
            ));
        }
    }

    let latest_event_run_id = input
        .runs
        .iter()
        .filter_map(|run| run.event_occurred_at.map(|ts| (ts, run.id.as_str())))
        .fold(None::<(i64, &str)>, |best, (ts, id)| match best {
            Some((best_ts, _)) if best_ts >= ts => best,
            _ => Some((ts, id)),
        })
        .map(|(_, id)| id.to_string());

    let matched_rule = input
        .triggers
        .iter()
        .find(|trigger| trigger.id == input.event.trigger_id);

    let takes_automation =
        input.enabled && input.event.occurred_at >= input.created_at && matched_rule.is_some();

    let filter_matched = match matched_rule {
        Some(rule) if input.match_filters => rule_matches_event_filters(rule, &input.event),
        Some(_) => true,
        None => false,
    };

    let claimed = input.has_once && once_claimed(&input.runs);

    let duplicate_run_id = input
        .runs
        .iter()
        .find(|run| run.trigger == "event" && run_has_event(run, &input.event.key))
        .map(|run| run.id.clone());

    // Events are never wake-gated, so wakeGateDelayMs is 0.
    let missed = missed_beyond_grace(
        input.missed_run_grace_minutes,
        input.event.occurred_at,
        input.now,
        0,
    );

    let decision = if !takes_automation {
        EventTriggerDecision::IgnoreNotTaking
    } else if !filter_matched {
        EventTriggerDecision::IgnoreFilterMismatch
    } else if claimed {
        EventTriggerDecision::IgnoreOnceClaimed
    } else if duplicate_run_id.is_some() {
        EventTriggerDecision::DedupedExistingRun
    } else if missed {
        EventTriggerDecision::MissedBeyondGrace
    } else {
        EventTriggerDecision::Admit
    };

    Ok(EventTriggerEvaluation {
        takes_automation,
        filter_matched,
        once_claimed: claimed,
        duplicate_run_id,
        missed_beyond_grace: missed,
        decision,
        latest_event_run_id,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn utc_ms(year: i16, month: i8, day: i8, hour: i8, minute: i8) -> i64 {
        let dt = Date::new(year, month, day).unwrap().at(hour, minute, 0, 0);
        TimeZone::UTC
            .to_ambiguous_zoned_datetime(dt)
            .compatible()
            .unwrap()
            .timestamp()
            .as_millisecond()
    }

    #[test]
    fn cron_and_rrule_due_window_calculations() {
        let dtstart = utc_ms(2026, 11, 27, 0, 0);
        let now = utc_ms(2026, 11, 27, 12, 1);

        let latest = latest_automation_occurrence_at_or_before(
            "FREQ=DAILY;BYHOUR=12;BYMINUTE=0",
            dtstart,
            now,
            Some("UTC"),
        )
        .unwrap();
        assert_eq!(latest, Some(utc_ms(2026, 11, 27, 12, 0)));

        let next = next_automation_occurrence_after(
            "FREQ=DAILY;BYHOUR=12;BYMINUTE=0",
            dtstart,
            now,
            Some("UTC"),
        )
        .unwrap();
        assert_eq!(next, utc_ms(2026, 11, 28, 12, 0));

        // Vixie cron: both DOM and DOW restricted => OR semantics
        let cron_next = next_automation_occurrence_after(
            "30 9 15 * 1",
            utc_ms(2026, 6, 1, 0, 0),
            utc_ms(2026, 6, 1, 0, 0),
            Some("UTC"),
        )
        .unwrap();
        // 2026-06-01 is Monday (dow=1), so 09:30 on June 1 matches even though DOM != 15.
        assert_eq!(cron_next, utc_ms(2026, 6, 1, 9, 30));

        // Wildcard step */2 is NOT restricted => AND semantics
        let cron_step = next_automation_occurrence_after(
            "0 10 */2 * 1",
            utc_ms(2026, 6, 1, 0, 0),
            utc_ms(2026, 6, 1, 0, 0),
            Some("UTC"),
        )
        .unwrap();
        // June 1 is odd (1 in */2 = 1,3,5,...) and Monday => matches June 1 10:00
        assert_eq!(cron_step, utc_ms(2026, 6, 1, 10, 0));
    }

    #[test]
    fn oneshot_due_and_expiry_and_claimed_windows() {
        let created = utc_ms(2026, 11, 1, 0, 0);
        let deadline = utc_ms(2026, 11, 10, 9, 0);

        // Before deadline -> not due
        let not_due = evaluate_due_run_window(&DueRunWindowInput {
            enabled: true,
            created_at: created,
            next_run_at: deadline,
            dtstart: created,
            rrule: "FREQ=DAILY;BYHOUR=0;BYMINUTE=0".to_string(),
            timezone: Some("UTC".to_string()),
            missed_run_grace_minutes: 5,
            once: Some(AutomationOnceSpec { by: Some(deadline) }),
            runs: vec![],
            now: deadline - 1,
            wake_gate_delay_ms: 0,
        })
        .unwrap();
        assert_eq!(not_due.action, DueRunAction::NotDue);
        assert!(!not_due.due);

        // At deadline -> once_run_deadline
        let at_deadline = evaluate_due_run_window(&DueRunWindowInput {
            enabled: true,
            created_at: created,
            next_run_at: deadline,
            dtstart: created,
            rrule: "FREQ=DAILY;BYHOUR=0;BYMINUTE=0".to_string(),
            timezone: Some("UTC".to_string()),
            missed_run_grace_minutes: 5,
            once: Some(AutomationOnceSpec { by: Some(deadline) }),
            runs: vec![],
            now: deadline,
            wake_gate_delay_ms: 0,
        })
        .unwrap();
        assert_eq!(at_deadline.action, DueRunAction::OnceRunDeadline);
        assert_eq!(at_deadline.scheduled_for, Some(deadline));

        // No deadline past WAIT_EXPIRY_MS -> once_expire
        let expired = evaluate_due_run_window(&DueRunWindowInput {
            enabled: true,
            created_at: created,
            next_run_at: created + WAIT_EXPIRY_MS,
            dtstart: created,
            rrule: "FREQ=DAILY;BYHOUR=0;BYMINUTE=0".to_string(),
            timezone: Some("UTC".to_string()),
            missed_run_grace_minutes: 5,
            once: Some(AutomationOnceSpec { by: None }),
            runs: vec![],
            now: created + WAIT_EXPIRY_MS,
            wake_gate_delay_ms: 0,
        })
        .unwrap();
        assert_eq!(expired.action, DueRunAction::OnceExpire);

        // Finished claimed wait -> remove_finished_wait
        let finished = evaluate_due_run_window(&DueRunWindowInput {
            enabled: true,
            created_at: created,
            next_run_at: deadline,
            dtstart: created,
            rrule: "FREQ=DAILY;BYHOUR=0;BYMINUTE=0".to_string(),
            timezone: Some("UTC".to_string()),
            missed_run_grace_minutes: 5,
            once: Some(AutomationOnceSpec { by: Some(deadline) }),
            runs: vec![AutomationRunSummary {
                id: "run-1".to_string(),
                status: "completed".to_string(),
                trigger: "event".to_string(),
                error_code: None,
                event_key: None,
                event_occurred_at: None,
                event_keys: vec![],
            }],
            now: deadline - 1000,
            wake_gate_delay_ms: 0,
        })
        .unwrap();
        assert!(finished.remove_finished_wait);
        assert_eq!(finished.action, DueRunAction::RemoveFinishedWait);
    }

    #[test]
    fn work_hours_overnight_and_cross_timezone_and_next_available() {
        // 2026-11-27 is Friday (weekday = 6 in Sunday=1 numbering)
        // Overnight shift: Friday 22:00 -> Saturday 06:00 in Asia/Shanghai (UTC+8)
        let wh = BotWorkHours {
            time_zone: Some("Asia/Shanghai".to_string()),
            windows: vec![BotWorkHourWindow {
                start_minute: 22 * 60,
                end_minute: 6 * 60,
                weekdays: vec![6], // Friday
            }],
        };

        // Friday 2026-11-27 21:30 CST = 13:30 UTC -> off duty, next available 22:00 CST (14:00 UTC)
        let before = evaluate_bot_work_hours(&BotWorkHoursInput {
            work_hours: Some(wh.clone()),
            trigger: "event".to_string(),
            now: utc_ms(2026, 11, 27, 13, 30),
        })
        .unwrap();
        assert!(!before.working_now);
        assert!(!before.allowed);
        assert_eq!(
            before.hold_error_code.as_deref(),
            Some("botOutsideWorkHours")
        );
        assert_eq!(before.next_available_at, Some(utc_ms(2026, 11, 27, 14, 0)));

        // Saturday 2026-11-28 02:00 CST = 2026-11-27 18:00 UTC -> inside Friday's overnight tail!
        let overnight_tail = evaluate_bot_work_hours(&BotWorkHoursInput {
            work_hours: Some(wh.clone()),
            trigger: "scheduled".to_string(),
            now: utc_ms(2026, 11, 27, 18, 0),
        })
        .unwrap();
        assert!(overnight_tail.working_now);
        assert!(overnight_tail.allowed);
        assert_eq!(overnight_tail.hold_error_code, None);

        // Manual trigger bypasses off-duty hold
        let manual = evaluate_bot_work_hours(&BotWorkHoursInput {
            work_hours: Some(wh),
            trigger: "manual".to_string(),
            now: utc_ms(2026, 11, 27, 13, 30),
        })
        .unwrap();
        assert!(!manual.working_now);
        assert!(manual.allowed);
        assert_eq!(manual.hold_error_code, None);
    }

    #[test]
    fn event_trigger_matching_dedupe_and_grace_window() {
        let created = utc_ms(2026, 11, 27, 8, 0);
        let occurred = utc_ms(2026, 11, 27, 9, 0);

        let base_rule = AutomationTriggerRule {
            id: "trg-1".to_string(),
            source: Some("github".to_string()),
            event: Some("comment".to_string()),
            places: Some(vec!["acme/app".to_string()]),
            text_contains: Some("deploy".to_string()),
            label: None,
            run: None,
            subject: Some("acme/app#42".to_string()),
            from: Some(vec!["alice".to_string()]),
            on_owner_message: None,
            from_owner: None,
        };

        // Filter match + admit
        let admitted = evaluate_event_trigger(&EventTriggerEvalInput {
            enabled: true,
            created_at: created,
            missed_run_grace_minutes: 5,
            has_once: false,
            triggers: vec![base_rule.clone()],
            event: AutomationEventCandidate {
                trigger_id: "trg-1".to_string(),
                source: Some("github".to_string()),
                event: Some("comment".to_string()),
                key: "ev-1".to_string(),
                subject: Some("acme/app#42".to_string()),
                occurred_at: occurred,
                actor_id: Some("alice".to_string()),
                from_owner: None,
                place: Some("acme/app".to_string()),
                text: Some("Please DEPLOY now".to_string()),
                label: None,
                run: None,
                on_owner_message: None,
            },
            runs: vec![],
            now: occurred + 60_000,
            match_filters: true,
        })
        .unwrap();
        assert_eq!(admitted.decision, EventTriggerDecision::Admit);
        assert!(admitted.takes_automation);
        assert!(admitted.filter_matched);

        // Dedupe against folded eventKeys
        let deduped = evaluate_event_trigger(&EventTriggerEvalInput {
            enabled: true,
            created_at: created,
            missed_run_grace_minutes: 5,
            has_once: false,
            triggers: vec![base_rule.clone()],
            event: AutomationEventCandidate {
                trigger_id: "trg-1".to_string(),
                source: Some("github".to_string()),
                event: Some("comment".to_string()),
                key: "ev-old".to_string(),
                subject: Some("acme/app#42".to_string()),
                occurred_at: occurred,
                actor_id: Some("alice".to_string()),
                from_owner: None,
                place: Some("acme/app".to_string()),
                text: Some("deploy".to_string()),
                label: None,
                run: None,
                on_owner_message: None,
            },
            runs: vec![AutomationRunSummary {
                id: "run-99".to_string(),
                status: "pending".to_string(),
                trigger: "event".to_string(),
                error_code: None,
                event_key: Some("ev-latest".to_string()),
                event_occurred_at: Some(occurred + 5000),
                event_keys: vec!["ev-old".to_string()],
            }],
            now: occurred + 60_000,
            match_filters: true,
        })
        .unwrap();
        assert_eq!(deduped.decision, EventTriggerDecision::DedupedExistingRun);
        assert_eq!(deduped.duplicate_run_id.as_deref(), Some("run-99"));
        assert_eq!(deduped.latest_event_run_id.as_deref(), Some("run-99"));

        // Event from before automation createdAt is ignored
        let stale = evaluate_event_trigger(&EventTriggerEvalInput {
            enabled: true,
            created_at: created,
            missed_run_grace_minutes: 5,
            has_once: false,
            triggers: vec![base_rule],
            event: AutomationEventCandidate {
                trigger_id: "trg-1".to_string(),
                source: Some("github".to_string()),
                event: Some("comment".to_string()),
                key: "ev-2".to_string(),
                subject: None,
                occurred_at: created - 1,
                actor_id: None,
                from_owner: None,
                place: None,
                text: None,
                label: None,
                run: None,
                on_owner_message: None,
            },
            runs: vec![],
            now: occurred,
            match_filters: false,
        })
        .unwrap();
        assert_eq!(stale.decision, EventTriggerDecision::IgnoreNotTaking);
        assert!(!stale.takes_automation);
    }

    #[test]
    fn enforces_bug001_capacity_bounds_and_bug006_nel_whitespace() {
        // BUG-001: > MAX_WORK_HOUR_WINDOWS rejected
        let too_many_windows = BotWorkHours {
            time_zone: Some("UTC".to_string()),
            windows: (0..=MAX_WORK_HOUR_WINDOWS)
                .map(|_| BotWorkHourWindow {
                    start_minute: 0,
                    end_minute: 60,
                    weekdays: vec![1],
                })
                .collect(),
        };
        assert!(
            evaluate_bot_work_hours(&BotWorkHoursInput {
                work_hours: Some(too_many_windows),
                trigger: "scheduled".to_string(),
                now: utc_ms(2026, 11, 27, 9, 0),
            })
            .is_err()
        );

        // BUG-001: > MAX_AUTOMATION_RUNS_PER_EVAL rejected
        let too_many_runs: Vec<AutomationRunSummary> = (0..=MAX_AUTOMATION_RUNS_PER_EVAL)
            .map(|idx| AutomationRunSummary {
                id: format!("r-{idx}"),
                status: "completed".to_string(),
                trigger: "scheduled".to_string(),
                error_code: None,
                event_key: None,
                event_occurred_at: None,
                event_keys: vec![],
            })
            .collect();
        assert!(
            evaluate_due_run_window(&DueRunWindowInput {
                enabled: true,
                created_at: 0,
                next_run_at: 0,
                dtstart: 0,
                rrule: "FREQ=DAILY;BYHOUR=9;BYMINUTE=0".to_string(),
                timezone: Some("UTC".to_string()),
                missed_run_grace_minutes: 5,
                once: None,
                runs: too_many_runs,
                now: 1000,
                wake_gate_delay_ms: 0,
            })
            .is_err()
        );

        // BUG-006: U+0085 (NEL) is NOT JS whitespace
        assert!(!is_js_whitespace('\u{0085}'));
        assert!(is_js_whitespace('\u{00A0}'));
        assert!(is_js_whitespace('\u{FEFF}'));
    }

    #[test]
    fn handles_dst_transitions_and_ndjson_roundtrip() {
        // 2026-03-08 is US DST spring-forward in America/New_York (02:00 -> 03:00).
        // Fixed time 02:30 moves forward to 03:30 EDT (= 07:30 UTC).
        let spring_next = next_automation_occurrence_after(
            "30 2 * * *",
            utc_ms(2026, 3, 8, 5, 0),
            utc_ms(2026, 3, 8, 5, 0),
            Some("America/New_York"),
        )
        .unwrap();
        assert_eq!(spring_next, utc_ms(2026, 3, 8, 7, 30));

        // 2026-11-01 is US DST fall-back in America/New_York (01:30 occurs twice: EDT=05:30Z, EST=06:30Z).
        // Fixed time 01:30 fires once on its first pass (05:30Z).
        let fall_next = next_automation_occurrence_after(
            "30 1 * * *",
            utc_ms(2026, 11, 1, 4, 0),
            utc_ms(2026, 11, 1, 4, 0),
            Some("America/New_York"),
        )
        .unwrap();
        assert_eq!(fall_next, utc_ms(2026, 11, 1, 5, 30));

        // Verify NDJSON protocol round-trip via serve_tools_policy_ops
        let req = r#"{"op":"evaluate_bot_work_hours","workHours":{"timeZone":"UTC","windows":[{"startMinute":540,"endMinute":1020,"weekdays":[6]}]},"trigger":"scheduled","now":1795766400000}"#;
        let mut out = Vec::new();
        crate::policy_ops::serve_tools_policy_ops(format!("{req}\n").as_bytes(), &mut out).unwrap();
        let resp: serde_json::Value = serde_json::from_slice(&out).unwrap();
        assert_eq!(resp["ok"], serde_json::json!(true));
        assert_eq!(resp["evaluation"]["workingNow"], serde_json::json!(false));
        assert_eq!(resp["evaluation"]["allowed"], serde_json::json!(false));
        assert_eq!(
            resp["evaluation"]["holdErrorCode"],
            serde_json::json!("botOutsideWorkHours")
        );
    }
}
