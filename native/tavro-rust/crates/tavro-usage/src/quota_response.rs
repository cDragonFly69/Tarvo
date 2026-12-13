// Pure, bounded quota response parsing and mapping for provider rate limits (7.1).
// Preserves JS whitespace, clamping, and error semantics without network or credential authority.

use chrono::{DateTime, Datelike, NaiveDate, TimeZone, Timelike, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const MAX_QUOTA_PAYLOAD_BYTES: usize = 2 * 1024 * 1024;
pub const MAX_STATUS_PAYLOAD_CHARS: usize = 1_000_000;
const SESSION_WINDOW_MINUTES: u64 = 300;
const WEEKLY_WINDOW_MINUTES: u64 = 10_080;
const MONTHLY_WINDOW_MINUTES: u64 = 43_200;

/// Matches JS `String.prototype.trim()` (excludes U+0085 NEL, unlike Rust `str::trim()`).
pub fn is_js_whitespace(ch: char) -> bool {
    matches!(
        ch,
        '\t' | '\n'
            | '\u{000B}'
            | '\u{000C}'
            | '\r'
            | ' '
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

pub fn trim_js(input: &str) -> &str {
    input.trim_matches(is_js_whitespace)
}

fn clamp_percent(value: f64) -> f64 {
    value.clamp(0.0, 100.0)
}

fn serialize_js_number(value: f64) -> Value {
    if value.is_finite()
        && value.fract() == 0.0
        && (-9_007_199_254_740_991.0..=9_007_199_254_740_991.0).contains(&value)
    {
        Value::Number(serde_json::Number::from(value as i64))
    } else {
        serde_json::Number::from_f64(value)
            .map(Value::Number)
            .unwrap_or(Value::Null)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RateLimitWindow {
    pub used_percent: f64,
    pub window_minutes: u64,
    pub resets_at: Option<i64>,
    pub reset_description: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RateLimitBucket {
    pub name: String,
    pub used_percent: f64,
    pub window_minutes: u64,
    pub resets_at: Option<i64>,
    pub reset_description: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageMetadata {
    pub source: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub attempted_sources: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub failure_kind: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderRateLimits {
    pub provider: String,
    pub session: Option<RateLimitWindow>,
    pub weekly: Option<RateLimitWindow>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub monthly: Option<RateLimitWindow>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub buckets: Option<Vec<RateLimitBucket>>,
    pub updated_at: Value,
    pub status: String,
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub usage_metadata: Option<UsageMetadata>,
}

// --- Antigravity ---

#[derive(Debug, Deserialize)]
struct AntigravityReply {
    status: String,
    command: AntigravityCommand,
}

#[derive(Debug, Deserialize)]
struct AntigravityCommand {
    name: String,
    data: AntigravityCommandData,
}

#[derive(Debug, Deserialize)]
struct AntigravityCommandData {
    groups: Vec<AntigravityGroup>,
}

#[derive(Debug, Deserialize)]
struct AntigravityGroup {
    name: String,
    buckets: Vec<AntigravityBucket>,
}

#[derive(Debug, Deserialize)]
struct AntigravityBucket {
    id: String,
    #[serde(default)]
    name: Option<String>,
    window: String,
    remaining_fraction: f64,
    #[serde(default)]
    reset_time: Option<String>,
}

fn antigravity_window_minutes(window: &str) -> Option<u64> {
    let lower = window.to_ascii_lowercase();
    match lower.as_str() {
        "daily" => return Some(1_440),
        "weekly" => return Some(10_080),
        "monthly" => return Some(43_200),
        _ => {}
    }
    let unit = lower.chars().last()?;
    if unit != 'h' && unit != 'd' {
        return None;
    }
    let num_str = &lower[..lower.len() - 1];
    if num_str.is_empty() || !num_str.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let n: u64 = num_str.parse().ok()?;
    let mult = if unit == 'h' { 60 } else { 1_440 };
    let minutes = n.checked_mul(mult)?;
    if minutes > 0 && minutes <= 9_007_199_254_740_991 {
        Some(minutes)
    } else {
        None
    }
}

fn parse_iso_datetime_with_offset_ms(raw: &str) -> Option<i64> {
    DateTime::parse_from_rfc3339(raw)
        .ok()
        .map(|dt| dt.timestamp_millis())
}

pub fn parse_antigravity_usage_stdout(stdout: &str, now_ms: f64) -> Option<ProviderRateLimits> {
    if stdout.len() > MAX_QUOTA_PAYLOAD_BYTES {
        return None;
    }
    let reply: AntigravityReply = serde_json::from_str(trim_js(stdout)).ok()?;
    if reply.status != "SUCCESS" || reply.command.name != "usage" {
        return None;
    }

    let mut buckets = Vec::new();
    for group in reply.command.data.groups {
        let group_name = trim_js(&group.name);
        if group_name.is_empty() {
            return None;
        }
        let mut group_buckets = Vec::new();
        for bucket in group.buckets {
            if bucket.id.is_empty() || !bucket.remaining_fraction.is_finite() {
                return None;
            }
            if let Some(ref bname) = bucket.name
                && trim_js(bname).is_empty()
            {
                return None;
            }
            let parsed_reset = match bucket.reset_time {
                Some(ref ts) => Some(parse_iso_datetime_with_offset_ms(ts)?),
                None => None,
            };
            let Some(minutes) = antigravity_window_minutes(&bucket.window) else {
                continue;
            };
            let label = bucket
                .name
                .as_deref()
                .map(trim_js)
                .filter(|s| !s.is_empty())
                .unwrap_or(&bucket.window);
            group_buckets.push(RateLimitBucket {
                name: format!("{group_name} · {label}"),
                used_percent: clamp_percent((1.0 - bucket.remaining_fraction) * 100.0),
                window_minutes: minutes,
                resets_at: parsed_reset.filter(|&ms| ms > 0),
                reset_description: None,
            });
        }
        group_buckets.sort_by_key(|b| b.window_minutes);
        buckets.extend(group_buckets);
    }

    let ok = !buckets.is_empty();
    Some(ProviderRateLimits {
        provider: "antigravity".to_string(),
        session: None,
        weekly: None,
        monthly: None,
        buckets: Some(buckets),
        updated_at: serialize_js_number(now_ms),
        status: if ok { "ok" } else { "unavailable" }.to_string(),
        error: if ok {
            None
        } else {
            Some("Antigravity did not report any supported quota windows.".to_string())
        },
        usage_metadata: Some(UsageMetadata {
            source: "cli".to_string(),
            attempted_sources: Some(vec!["cli".to_string()]),
            failure_kind: if ok {
                None
            } else {
                Some("usage-unavailable".to_string())
            },
        }),
    })
}

// --- Muse ---

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum MuseUsageReading {
    Ok {
        limits: Box<MuseRateLimits>,
    },
    #[serde(rename_all = "camelCase")]
    NoAllowance {
        failure_kind: String,
        message: String,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MuseRateLimits {
    pub provider: String,
    pub session: Option<RateLimitWindow>,
    pub weekly: Option<RateLimitWindow>,
    pub updated_at: Value,
    pub plan_type: Option<String>,
    pub error: Option<String>,
    pub status: String,
    pub usage_metadata: UsageMetadata,
}

fn parse_muse_window(value: Option<&Value>, window_minutes: u64) -> Result<Option<RateLimitWindow>, ()> {
    let Some(val) = value else {
        return Ok(None);
    };
    if val.is_null() {
        return Ok(None);
    }
    let obj = val.as_object().ok_or(())?;
    let used_percent = obj.get("usedPercent").and_then(|v| v.as_f64()).ok_or(())?;
    if !used_percent.is_finite() || used_percent < 0.0 {
        return Err(());
    }
    let resets_at = match obj.get("resetsAtMs") {
        None | Some(Value::Null) => None,
        Some(v) => {
            let ms = v.as_f64().ok_or(())?;
            if !ms.is_finite() || ms <= 0.0 {
                return Err(());
            }
            Some(ms as i64)
        }
    };
    Ok(Some(RateLimitWindow {
        used_percent: clamp_percent(used_percent),
        window_minutes,
        resets_at,
        reset_description: None,
    }))
}

fn describe_muse_missing_allowance(reason: Option<&str>) -> (&'static str, &'static str) {
    match reason {
        Some("api_key") => (
            "no-subscription",
            "Muse usage is unavailable. Muse is signed in with an API key, not a subscription.",
        ),
        Some("no_allowance") => (
            "no-subscription",
            "Muse usage is unavailable. This account has no Muse subscription allowance.",
        ),
        _ => (
            "usage-unavailable",
            "Muse usage is unavailable. Muse did not report a subscription allowance.",
        ),
    }
}

pub fn parse_muse_usage_stdout(stdout: &str, now_ms: f64) -> Option<MuseUsageReading> {
    if stdout.len() > MAX_QUOTA_PAYLOAD_BYTES {
        return None;
    }
    let payload: Value = serde_json::from_str(trim_js(stdout)).ok()?;
    let obj = payload.as_object()?;
    if obj.get("schemaVersion").and_then(|v| v.as_i64()) != Some(1) {
        return None;
    }
    let allowance = obj.get("allowance")?;
    let reason = obj.get("reason").and_then(|v| v.as_str());
    if allowance.is_null() {
        let (failure_kind, message) = describe_muse_missing_allowance(reason);
        return Some(MuseUsageReading::NoAllowance {
            failure_kind: failure_kind.to_string(),
            message: message.to_string(),
        });
    }
    let allowance_obj = allowance.as_object()?;
    let session = parse_muse_window(allowance_obj.get("window"), SESSION_WINDOW_MINUTES).ok()?;
    let weekly = parse_muse_window(allowance_obj.get("weekly"), WEEKLY_WINDOW_MINUTES).ok()?;
    if session.is_none() && weekly.is_none() {
        let (failure_kind, message) = describe_muse_missing_allowance(reason);
        return Some(MuseUsageReading::NoAllowance {
            failure_kind: failure_kind.to_string(),
            message: message.to_string(),
        });
    }
    let plan_type = allowance_obj
        .get("tier")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);
    Some(MuseUsageReading::Ok {
        limits: Box::new(MuseRateLimits {
            provider: "muse".to_string(),
            session,
            weekly,
            updated_at: serialize_js_number(now_ms),
            plan_type,
            error: None,
            status: "ok".to_string(),
            usage_metadata: UsageMetadata {
                source: "cli".to_string(),
                attempted_sources: Some(vec!["cli".to_string()]),
                failure_kind: None,
            },
        }),
    })
}

// --- OpenCode Go ---

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenCodeGoUsageWindows {
    pub session: RateLimitWindow,
    pub weekly: RateLimitWindow,
    pub monthly: Option<RateLimitWindow>,
}

fn parse_js_date_ms(raw: &Value) -> Option<i64> {
    let s = raw.as_str()?;
    if trim_js(s).is_empty() {
        return None;
    }
    DateTime::parse_from_rfc3339(s)
        .ok()
        .map(|dt| dt.timestamp_millis())
        .or_else(|| {
            NaiveDate::parse_from_str(s, "%Y-%m-%d")
                .ok()
                .and_then(|d| d.and_hms_opt(0, 0, 0))
                .map(|dt| Utc.from_utc_datetime(&dt).timestamp_millis())
        })
}

fn percent_meter_to_window(meter: Option<&Value>, window_minutes: u64) -> Option<RateLimitWindow> {
    let obj = meter?.as_object()?;
    let percent = obj.get("percent")?.as_f64()?;
    if !percent.is_finite() {
        return None;
    }
    Some(RateLimitWindow {
        used_percent: clamp_percent(percent),
        window_minutes,
        resets_at: obj.get("resetsAt").and_then(parse_js_date_ms),
        reset_description: None,
    })
}

pub fn parse_opencode_go_usage_payload(text: &str) -> Option<OpenCodeGoUsageWindows> {
    if text.is_empty() || text.chars().count() > MAX_STATUS_PAYLOAD_CHARS {
        return None;
    }
    let payload: Value = serde_json::from_str(text).ok()?;
    let usage = payload.as_object()?.get("usage")?.as_object()?;
    let session = percent_meter_to_window(usage.get("rolling"), SESSION_WINDOW_MINUTES)?;
    let weekly = percent_meter_to_window(usage.get("weekly"), WEEKLY_WINDOW_MINUTES)?;
    let monthly = percent_meter_to_window(usage.get("monthly"), MONTHLY_WINDOW_MINUTES);
    Some(OpenCodeGoUsageWindows {
        session,
        weekly,
        monthly,
    })
}

pub fn parse_opencode_go_billing_status(text: &str) -> Option<f64> {
    if text.is_empty() || text.chars().count() > MAX_STATUS_PAYLOAD_CHARS {
        return None;
    }
    let payload: Value = serde_json::from_str(text).ok()?;
    let obj = payload.as_object()?;
    if obj.get("billingMode").and_then(|v| v.as_str()) != Some("prepaid")
        || obj.get("mode").and_then(|v| v.as_str()) != Some("pay-as-you-go")
    {
        return None;
    }
    let raw = obj.get("balanceMicroCents")?.as_str()?;
    let digits = raw.strip_prefix('-').unwrap_or(raw);
    if digits.is_empty() || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let micro_cents: i64 = raw.parse().ok()?;
    if micro_cents.abs() > 9_007_199_254_740_991 {
        return None;
    }
    Some((micro_cents as f64) / 100_000_000.0)
}

pub fn is_opencode_go_no_access(text: &str) -> bool {
    if text.is_empty() || text.chars().count() > MAX_STATUS_PAYLOAD_CHARS {
        return false;
    }
    let Ok(payload) = serde_json::from_str::<Value>(text) else {
        return false;
    };
    if payload.is_null() {
        return true;
    }
    if let Some(obj) = payload.as_object() {
        return obj.get("access") == Some(&Value::Null) && !obj.contains_key("error");
    }
    false
}

// --- Kimi ---

fn to_finite_number(val: Option<&Value>) -> Option<f64> {
    let val = val?;
    if let Some(n) = val.as_f64() {
        return n.is_finite().then_some(n);
    }
    if let Some(s) = val.as_str() {
        let trimmed = trim_js(s);
        if trimmed.is_empty() {
            return Some(0.0);
        }
        return trimmed.parse::<f64>().ok().filter(|n| n.is_finite());
    }
    None
}

fn kimi_window_to_minutes(window: Option<&Value>) -> Option<u64> {
    let obj = window?.as_object()?;
    let duration = to_finite_number(obj.get("duration"))?;
    let unit = obj
        .get("timeUnit")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_ascii_uppercase();
    let raw = if unit.contains("MINUTE") {
        duration
    } else if unit.contains("HOUR") {
        duration * 60.0
    } else if unit.contains("DAY") {
        duration * 60.0 * 24.0
    } else if unit.contains("SECOND") {
        (duration / 60.0).round()
    } else {
        duration
    };
    if raw.is_finite() && raw >= 0.0 {
        Some(raw as u64)
    } else {
        None
    }
}

fn map_kimi_detail(detail: Option<&Value>, window_minutes: u64) -> Option<RateLimitWindow> {
    let obj = detail?.as_object()?;
    let limit = to_finite_number(obj.get("limit"))?;
    let mut used = to_finite_number(obj.get("used"));
    if used.is_none()
        && let Some(remaining) = to_finite_number(obj.get("remaining"))
    {
        used = Some(limit - remaining);
    }
    let used = used?;
    if limit <= 0.0 {
        return None;
    }
    let reset_val = obj.get("resetTime").or_else(|| obj.get("resetAt"));
    let resets_at = reset_val.and_then(parse_js_date_ms).filter(|&ms| ms != 0);
    Some(RateLimitWindow {
        used_percent: clamp_percent((used / limit) * 100.0),
        window_minutes,
        resets_at,
        reset_description: None,
    })
}

pub fn map_kimi_usage_response(payload: &Value, now_ms: f64) -> ProviderRateLimits {
    let obj = payload.as_object();
    let weekly = map_kimi_detail(obj.and_then(|o| o.get("usage")), WEEKLY_WINDOW_MINUTES);
    let mut session: Option<RateLimitWindow> = None;
    if let Some(limits) = obj.and_then(|o| o.get("limits")).and_then(|v| v.as_array()) {
        for limit in limits {
            let lobj = match limit.as_object() {
                Some(o) => o,
                None => continue,
            };
            let minutes =
                kimi_window_to_minutes(lobj.get("window")).unwrap_or(SESSION_WINDOW_MINUTES);
            let Some(mapped) = map_kimi_detail(lobj.get("detail"), minutes) else {
                continue;
            };
            let replace = match &session {
                None => true,
                Some(prev) => {
                    minutes.abs_diff(SESSION_WINDOW_MINUTES)
                        < prev.window_minutes.abs_diff(SESSION_WINDOW_MINUTES)
                }
            };
            if replace {
                session = Some(mapped);
            }
        }
    }
    let monthly = obj
        .and_then(|o| o.get("usages"))
        .and_then(|v| v.as_object())
        .and_then(|u| u.get("limit_month_total"))
        .and_then(|v| v.as_object())
        .and_then(|entry| {
            let ratio = to_finite_number(entry.get("used_ratio"))?;
            let resets_at = entry
                .get("reset_time")
                .and_then(parse_js_date_ms)
                .filter(|&ms| ms != 0);
            Some(RateLimitWindow {
                used_percent: clamp_percent(ratio * 100.0),
                window_minutes: MONTHLY_WINDOW_MINUTES,
                resets_at,
                reset_description: None,
            })
        });

    let has_any = session.is_some() || weekly.is_some() || monthly.is_some();
    ProviderRateLimits {
        provider: "kimi".to_string(),
        session,
        weekly,
        monthly,
        buckets: None,
        updated_at: serialize_js_number(now_ms),
        status: if has_any { "ok" } else { "error" }.to_string(),
        error: if has_any {
            None
        } else {
            Some("Kimi usage response did not include quota windows".to_string())
        },
        usage_metadata: None,
    }
}

// --- Cursor ---

const CURSOR_MODELS_BUCKET_NAME: &str = "Cursor Models";
const CURSOR_OTHER_MODELS_BUCKET_NAME: &str = "Other Models";
const CURSOR_ON_DEMAND_BUCKET_NAME: &str = "On-demand";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CursorUsageMapping {
    pub monthly: Option<RateLimitWindow>,
    pub buckets: Vec<RateLimitBucket>,
    pub plan_type: Option<String>,
    pub is_unlimited: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CursorCurrentPeriodUsage {
    pub monthly: Option<RateLimitWindow>,
    pub buckets: Vec<RateLimitBucket>,
    pub plan_type: Option<String>,
    pub is_unlimited: bool,
    pub period_minutes: u64,
}

pub fn parse_cursor_timestamp_ms(value: Option<&Value>) -> Option<i64> {
    let value = value?;
    if let Some(n) = value.as_f64()
        && n.is_finite()
    {
        let ms = if n > 1e12 { n } else { n * 1000.0 };
        return Some(ms.trunc() as i64);
    }
    let s = value.as_str()?;
    let trimmed = trim_js(s);
    if trimmed.is_empty() {
        return None;
    }
    if trimmed.bytes().all(|b| b.is_ascii_digit()) {
        let n: f64 = trimmed.parse().ok()?;
        if n.is_finite() {
            let ms = if n > 1e12 { n } else { n * 1000.0 };
            return Some(ms.trunc() as i64);
        }
    }
    parse_js_date_ms(value)
}

fn cursor_window_minutes(start_ms: Option<i64>, end_ms: Option<i64>) -> u64 {
    match (start_ms, end_ms) {
        (Some(s), Some(e)) if e > s => (((e - s) as f64 / 60_000.0).round() as u64).max(1),
        _ => MONTHLY_WINDOW_MINUTES,
    }
}

fn cursor_pool_percent(pool: Option<&Value>, percent_field: &str) -> Option<f64> {
    let obj = pool?.as_object()?;
    let used = to_finite_number(obj.get("used"));
    let limit = to_finite_number(obj.get("limit"));
    if let (Some(u), Some(l)) = (used, limit)
        && l > 0.0
    {
        return Some((u / l) * 100.0);
    }
    to_finite_number(obj.get(percent_field))
}

pub fn map_cursor_usage_summary(data: &Value) -> CursorUsageMapping {
    let Some(summary) = data.as_object() else {
        return CursorUsageMapping {
            monthly: None,
            buckets: Vec::new(),
            plan_type: None,
            is_unlimited: false,
        };
    };
    let start_ms = parse_cursor_timestamp_ms(summary.get("billingCycleStart"));
    let end_ms = parse_cursor_timestamp_ms(summary.get("billingCycleEnd"));
    let window_minutes = cursor_window_minutes(start_ms, end_ms);
    let to_window = |percent: f64| RateLimitWindow {
        used_percent: clamp_percent(percent),
        window_minutes,
        resets_at: end_ms,
        reset_description: None,
    };

    let indiv = summary.get("individualUsage").and_then(|v| v.as_object());
    let primary = indiv.and_then(|i| i.get("plan")).filter(|v| !v.is_null());
    let fallback = indiv.and_then(|i| i.get("overall")).filter(|v| !v.is_null());
    let plan = if primary.and_then(|p| p.get("enabled")).and_then(|v| v.as_bool()) == Some(false)
        && fallback.and_then(|f| f.get("enabled")).and_then(|v| v.as_bool()) == Some(true)
    {
        fallback
    } else {
        primary.or(fallback)
    };

    let plan_enabled = plan
        .and_then(|p| p.get("enabled"))
        .and_then(|v| v.as_bool())
        != Some(false);
    let mut buckets = Vec::new();
    if plan_enabled
        && let Some(auto_pct) = to_finite_number(plan.and_then(|p| p.get("autoPercentUsed")))
    {
        let w = to_window(auto_pct);
        buckets.push(RateLimitBucket {
            name: CURSOR_MODELS_BUCKET_NAME.to_string(),
            used_percent: w.used_percent,
            window_minutes: w.window_minutes,
            resets_at: w.resets_at,
            reset_description: None,
        });
    }
    if plan_enabled
        && let Some(api_pct) = to_finite_number(plan.and_then(|p| p.get("apiPercentUsed")))
    {
        let w = to_window(api_pct);
        buckets.push(RateLimitBucket {
            name: CURSOR_OTHER_MODELS_BUCKET_NAME.to_string(),
            used_percent: w.used_percent,
            window_minutes: w.window_minutes,
            resets_at: w.resets_at,
            reset_description: None,
        });
    }
    let on_demand = indiv.and_then(|i| i.get("onDemand")).filter(|v| !v.is_null());
    if on_demand
        .and_then(|o| o.get("enabled"))
        .and_then(|v| v.as_bool())
        == Some(true)
        && let Some(od_pct) = cursor_pool_percent(on_demand, "totalPercentUsed")
    {
        let w = to_window(od_pct);
        buckets.push(RateLimitBucket {
            name: CURSOR_ON_DEMAND_BUCKET_NAME.to_string(),
            used_percent: w.used_percent,
            window_minutes: w.window_minutes,
            resets_at: w.resets_at,
            reset_description: None,
        });
    }

    let plan_percent = if plan_enabled {
        to_finite_number(plan.and_then(|p| p.get("totalPercentUsed")))
            .or_else(|| cursor_pool_percent(plan, "totalPercentUsed"))
    } else {
        None
    };
    let plan_type = summary
        .get("membershipType")
        .and_then(|v| v.as_str())
        .map(trim_js)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);

    CursorUsageMapping {
        monthly: plan_percent.map(to_window),
        buckets,
        plan_type,
        is_unlimited: summary
            .get("isUnlimited")
            .and_then(|v| v.as_bool())
            .unwrap_or(false),
    }
}

pub fn map_cursor_current_period_usage(data: &Value) -> Option<CursorCurrentPeriodUsage> {
    let obj = data.as_object()?;
    let start_ms = parse_cursor_timestamp_ms(obj.get("billingCycleStart"))?;
    let end_ms = parse_cursor_timestamp_ms(obj.get("billingCycleEnd"))?;
    if end_ms <= start_ms {
        return None;
    }
    let plan_usage = obj.get("planUsage")?;
    if !plan_usage.is_object() {
        return None;
    }
    let synth = serde_json::json!({
        "billingCycleStart": start_ms,
        "billingCycleEnd": end_ms,
        "individualUsage": { "plan": plan_usage }
    });
    let mapped = map_cursor_usage_summary(&synth);
    if mapped.monthly.is_some() || !mapped.buckets.is_empty() {
        Some(CursorCurrentPeriodUsage {
            monthly: mapped.monthly,
            buckets: mapped.buckets,
            plan_type: mapped.plan_type,
            is_unlimited: mapped.is_unlimited,
            period_minutes: cursor_window_minutes(Some(start_ms), Some(end_ms)),
        })
    } else {
        None
    }
}

fn add_one_month_utc(start_ms: i64) -> Option<i64> {
    let start = Utc.timestamp_millis_opt(start_ms).single()?;
    let (next_year, next_month) = if start.month() == 12 {
        (start.year() + 1, 1)
    } else {
        (start.year(), start.month() + 1)
    };
    let (after_year, after_month) = if next_month == 12 {
        (next_year + 1, 1)
    } else {
        (next_year, next_month + 1)
    };
    let first_of_after = NaiveDate::from_ymd_opt(after_year, after_month, 1)?;
    let last_day_of_next = first_of_after.pred_opt()?.day();
    let day = start.day().min(last_day_of_next);
    let target = NaiveDate::from_ymd_opt(next_year, next_month, day)?.and_hms_nano_opt(
        start.hour(),
        start.minute(),
        start.second(),
        start.nanosecond(),
    )?;
    Some(Utc.from_utc_datetime(&target).timestamp_millis())
}

pub fn map_cursor_legacy_request_quota(data: &Value) -> Option<RateLimitWindow> {
    let obj = data.as_object()?;
    let mut quotas: Vec<(&str, f64, f64)> = Vec::new();
    for (name, val) in obj {
        let Some(entry) = val.as_object() else {
            continue;
        };
        let Some(limit) = to_finite_number(entry.get("maxRequestUsage")) else {
            continue;
        };
        let Some(used) = to_finite_number(entry.get("numRequests")) else {
            continue;
        };
        if limit > 0.0 {
            quotas.push((name.as_str(), used, limit));
        }
    }
    if quotas.is_empty() {
        return None;
    }
    let selected = quotas
        .iter()
        .find(|(name, _, _)| *name == "gpt-4")
        .copied()
        .or_else(|| {
            quotas
                .into_iter()
                .max_by(|a, b| a.2.partial_cmp(&b.2).unwrap_or(std::cmp::Ordering::Equal))
        })?;
    let start_of_month = parse_cursor_timestamp_ms(obj.get("startOfMonth"));
    let resets_at = start_of_month.and_then(add_one_month_utc);
    Some(RateLimitWindow {
        used_percent: clamp_percent((selected.1 / selected.2) * 100.0),
        window_minutes: MONTHLY_WINDOW_MINUTES,
        resets_at,
        reset_description: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn js_trim_preserves_nel_u0085() {
        assert_eq!(trim_js(" \u{0085}hello "), "\u{0085}hello");
    }

    #[test]
    fn parses_antigravity_usage_and_sorts_buckets_per_group() {
        let payload = serde_json::json!({
            "status": "SUCCESS",
            "command": {
                "name": "usage",
                "data": {
                    "groups": [
                        {
                            "name": "Gemini Models",
                            "buckets": [
                                {
                                    "id": "w",
                                    "name": "Weekly",
                                    "window": "weekly",
                                    "remaining_fraction": 0.75,
                                    "reset_time": "2026-10-18T10:19:51Z"
                                },
                                {
                                    "id": "h",
                                    "name": "Five Hour",
                                    "window": "5h",
                                    "remaining_fraction": 0.4,
                                    "reset_time": "2026-10-14T11:34:51Z"
                                }
                            ]
                        }
                    ]
                }
            }
        });
        let parsed = parse_antigravity_usage_stdout(&payload.to_string(), 1234.0).unwrap();
        assert_eq!(parsed.status, "ok");
        let buckets = parsed.buckets.unwrap();
        assert_eq!(buckets.len(), 2);
        assert_eq!(buckets[0].window_minutes, 300);
        assert!((buckets[0].used_percent - 60.0).abs() < 1e-9);
        assert_eq!(buckets[1].window_minutes, 10_080);
    }

    #[test]
    fn parses_muse_no_allowance_and_ok() {
        let no_allow = r#"{"schemaVersion":1,"allowance":null,"reason":"api_key"}"#;
        let reading = parse_muse_usage_stdout(no_allow, 100.0).unwrap();
        assert!(matches!(reading, MuseUsageReading::NoAllowance { .. }));

        let ok_json = r#"{"schemaVersion":1,"allowance":{"tier":"pro","window":{"usedPercent":120,"resetsAtMs":1700000000000},"weekly":{"usedPercent":25}}}"#;
        let ok_reading = parse_muse_usage_stdout(ok_json, 100.0).unwrap();
        match ok_reading {
            MuseUsageReading::Ok { limits } => {
                assert_eq!(limits.session.unwrap().used_percent, 100.0);
                assert_eq!(limits.weekly.unwrap().used_percent, 25.0);
                assert_eq!(limits.plan_type.as_deref(), Some("pro"));
            }
            _ => panic!("expected ok"),
        }
    }

    #[test]
    fn parses_opencode_go_usage_and_billing() {
        let body = r#"{"usage":{"rolling":{"percent":12.5,"resetsAt":"2026-11-27T00:00:00.000Z"},"weekly":{"percent":40}}}"#;
        let win = parse_opencode_go_usage_payload(body).unwrap();
        assert_eq!(win.session.used_percent, 12.5);
        assert_eq!(win.weekly.used_percent, 40.0);
        assert!(win.monthly.is_none());

        let billing = r#"{"billingMode":"prepaid","mode":"pay-as-you-go","balanceMicroCents":"250000000"}"#;
        assert_eq!(parse_opencode_go_billing_status(billing), Some(2.5));
        assert!(is_opencode_go_no_access("null"));
        assert!(is_opencode_go_no_access(r#"{"access":null}"#));
    }

    #[test]
    fn maps_kimi_and_cursor_usage() {
        let kimi = serde_json::json!({
            "usage": { "limit": 100, "used": 25 },
            "limits": [{ "window": { "duration": 5, "timeUnit": "HOUR" }, "detail": { "limit": 10, "remaining": 3 } }],
            "usages": { "limit_month_total": { "used_ratio": 0.5 } }
        });
        let mapped_kimi = map_kimi_usage_response(&kimi, 5000.0);
        assert_eq!(mapped_kimi.session.unwrap().used_percent, 70.0);
        assert_eq!(mapped_kimi.weekly.unwrap().used_percent, 25.0);
        assert_eq!(mapped_kimi.monthly.unwrap().used_percent, 50.0);

        let cursor = serde_json::json!({
            "billingCycleStart": 1700000000,
            "billingCycleEnd": 1702592000,
            "membershipType": "pro",
            "individualUsage": {
                "plan": { "enabled": true, "used": 50, "limit": 200, "autoPercentUsed": 15 }
            }
        });
        let mapped_cursor = map_cursor_usage_summary(&cursor);
        assert_eq!(mapped_cursor.plan_type.as_deref(), Some("pro"));
        assert_eq!(mapped_cursor.monthly.unwrap().used_percent, 25.0);
        assert_eq!(mapped_cursor.buckets.len(), 1);
    }
}
