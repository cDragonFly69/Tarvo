// Pure, bounded quota window aggregation, cross-source merge, MiniMax parsing/redaction,
// Codex RPC/backend window mapping, and multi-account refresh scheduling (7.2).

use crate::quota_response::{MAX_QUOTA_PAYLOAD_BYTES, RateLimitWindow, trim_js};
use chrono::{DateTime, NaiveDateTime};
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const CLAUDE_SAME_WINDOW_TOLERANCE_MS: i64 = 60 * 1000;
pub const CLAUDE_SESSION_WINDOW_MINUTES: u64 = 300;
pub const CLAUDE_WEEKLY_WINDOW_MINUTES: u64 = 10_080;

pub const CODEX_SESSION_WINDOW_MINUTES: u64 = 300;
pub const CODEX_WEEKLY_WINDOW_MINUTES: u64 = 10_080;
pub const CODEX_MONTHLY_WINDOW_MINUTES: u64 = 43_200;
const CODEX_WINDOW_DURATION_TOLERANCE_MINUTES: f64 = 1.0;

pub const MINIMAX_UNAUTHENTICATED_STATUS_CODE: i64 = 1004;
pub const MINIMAX_SESSION_WINDOW_MINUTES: u64 = 300;
pub const MINIMAX_WEEKLY_WINDOW_MINUTES: u64 = 10_080;
pub const MAX_MINIMAX_MODEL_REMAINS: usize = 512;

pub const MIN_REFETCH_MS: i64 = 30 * 1000;
pub const ACTIVE_FAILURE_REFETCH_MS: i64 = 30 * 1000;
pub const MAX_ACTIVE_FAILURE_REFETCH_MS: i64 = 60 * 1000;
pub const INACTIVE_FETCH_DEBOUNCE_MS: i64 = 60 * 1000;
pub const MAX_PROVIDER_STATES: usize = 64;
pub const MAX_INACTIVE_ACCOUNTS: usize = 512;

const SENSITIVE_MINIMAX_COOKIE_NAMES: &[&str] = &[
    "_token",
    "_twpid",
    "_abck",
    "ak_bmsc",
    "bm_mi",
    "bm_sv",
    "bm_sz",
    "minimax_group_id_v2",
];

fn clamp_percent(value: f64) -> f64 {
    value.clamp(0.0, 100.0)
}

fn js_round(value: f64) -> f64 {
    // JS Math.round(x) rounds x + 0.5 toward -infinity (Math.floor(x + 0.5)).
    (value + 0.5).floor()
}

fn clamp_rounded_percent(value: f64) -> f64 {
    js_round(value).clamp(0.0, 100.0)
}

fn parse_finite_f64(value: &Value) -> Option<f64> {
    match value {
        Value::Number(n) => n.as_f64().filter(|v| v.is_finite()),
        _ => None,
    }
}

fn parse_number_or_numeric_string(value: &Value) -> Option<f64> {
    match value {
        Value::Number(n) => n.as_f64().filter(|v| v.is_finite()),
        Value::String(s) => {
            let trimmed = trim_js(s);
            if trimmed.is_empty() {
                None
            } else {
                trimmed.parse::<f64>().ok().filter(|v| v.is_finite())
            }
        }
        _ => None,
    }
}

fn parse_iso_timestamp_ms(s: &str) -> Option<i64> {
    if let Ok(dt) = DateTime::parse_from_rfc3339(s) {
        return Some(dt.timestamp_millis());
    }
    if let Ok(dt) = NaiveDateTime::parse_from_str(s, "%Y-%m-%dT%H:%M:%S%.f") {
        return Some(dt.and_utc().timestamp_millis());
    }
    if let Ok(dt) = NaiveDateTime::parse_from_str(s, "%Y-%m-%dT%H:%M:%S") {
        return Some(dt.and_utc().timestamp_millis());
    }
    if let Ok(dt) = NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M:%S") {
        return Some(dt.and_utc().timestamp_millis());
    }
    None
}

// --- A. Claude Multi-Source Window Deduplication & Stale Detection ---

#[derive(Debug, Clone, Deserialize)]
pub struct ClaudeUsageWindowInput {
    pub utilization: Option<f64>,
    pub used_percentage: Option<f64>,
    pub resets_at: Option<Value>,
}

/// 1e10 separates plausible epoch seconds (before 2286) from milliseconds (after 2001).
pub fn parse_claude_usage_reset_timestamp(value: Option<&Value>) -> Option<i64> {
    let val = value?;
    match val {
        Value::Number(n) => {
            let v = n.as_f64()?;
            if !v.is_finite() {
                return None;
            }
            let ms = if v > 10_000_000_000.0 { v } else { v * 1000.0 };
            Some(ms as i64)
        }
        Value::String(s) => {
            if s.is_empty() {
                return None;
            }
            let trimmed = trim_js(s);
            if !trimmed.is_empty()
                && let Ok(numeric) = trimmed.parse::<f64>()
                && numeric.is_finite()
            {
                let ms = if numeric > 10_000_000_000.0 {
                    numeric
                } else {
                    numeric * 1000.0
                };
                return Some(ms as i64);
            }
            parse_iso_timestamp_ms(trimmed)
        }
        _ => None,
    }
}

pub fn map_claude_usage_window(
    raw: Option<&ClaudeUsageWindowInput>,
    window_minutes: u64,
) -> Option<RateLimitWindow> {
    let raw = raw?;
    let used_percent = raw
        .utilization
        .filter(|v| v.is_finite())
        .or_else(|| raw.used_percentage.filter(|v| v.is_finite()))?;
    Some(RateLimitWindow {
        used_percent: clamp_percent(used_percent),
        window_minutes,
        resets_at: parse_claude_usage_reset_timestamp(raw.resets_at.as_ref()),
        reset_description: None,
    })
}

pub fn is_same_claude_usage_reset(a: Option<i64>, b: Option<i64>) -> bool {
    match (a, b) {
        (Some(x), Some(y)) => (x - y).abs() <= CLAUDE_SAME_WINDOW_TOLERANCE_MS,
        _ => a == b,
    }
}

pub fn is_same_claude_usage_window(
    a: Option<&RateLimitWindow>,
    b: Option<&RateLimitWindow>,
) -> bool {
    match (a, b) {
        (Some(x), Some(y)) => {
            x.used_percent == y.used_percent && is_same_claude_usage_reset(x.resets_at, y.resets_at)
        }
        (None, None) => true,
        _ => false,
    }
}

/// Within one window usage grows; a lower value or older reset is an idle session's stale snapshot.
pub fn is_stale_claude_usage_window(
    previous: Option<&RateLimitWindow>,
    incoming: &RateLimitWindow,
    now_ms: i64,
) -> bool {
    let Some(prev) = previous else {
        return false;
    };
    let (Some(prev_reset), Some(inc_reset)) = (prev.resets_at, incoming.resets_at) else {
        return false;
    };
    if prev_reset <= now_ms {
        return false;
    }
    if inc_reset < prev_reset - CLAUDE_SAME_WINDOW_TOLERANCE_MS {
        return true;
    }
    is_same_claude_usage_reset(Some(inc_reset), Some(prev_reset))
        && incoming.used_percent < prev.used_percent
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeExtraUsageBalance {
    pub balance: Option<f64>,
    pub unit: String,
    pub currency_code: String,
    pub spent: Option<f64>,
    pub spend_limit: Option<f64>,
    pub spent_percent: Option<f64>,
    pub enabled: bool,
    pub disabled_reason: Option<String>,
    pub resets_at: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeOAuthUsageResult {
    pub provider: String,
    pub session: Option<RateLimitWindow>,
    pub weekly: Option<RateLimitWindow>,
    pub fable_weekly: Option<RateLimitWindow>,
    pub monthly: Option<RateLimitWindow>,
    pub extra_usage: Option<ClaudeExtraUsageBalance>,
    pub updated_at: i64,
    pub error: Option<String>,
    pub status: String,
}

fn round_currency(value: f64) -> f64 {
    js_round(value * 100.0) / 100.0
}

fn map_claude_spend_limit_window(data: &Value) -> Option<RateLimitWindow> {
    let spend = data.get("spend")?;
    let limit = spend.get("limit").and_then(parse_finite_f64)?;
    if limit <= 0.0 {
        return None;
    }
    let used = spend.get("used").and_then(parse_finite_f64)?;
    let resets_at = parse_claude_usage_reset_timestamp(spend.get("resets_at"));
    Some(RateLimitWindow {
        used_percent: clamp_percent((used / limit) * 100.0),
        window_minutes: 43_200,
        resets_at,
        reset_description: None,
    })
}

fn map_claude_extra_usage(data: &Value) -> Option<ClaudeExtraUsageBalance> {
    let extra = data.get("extra_usage")?;
    if !extra.is_object() {
        return None;
    }
    let enabled = extra
        .get("is_enabled")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let monthly_limit = extra.get("monthly_limit").and_then(parse_finite_f64);
    let used_credits = extra.get("used_credits").and_then(parse_finite_f64);
    let utilization = extra.get("utilization").and_then(parse_finite_f64);
    let spend_limit = monthly_limit.map(|v| round_currency((v / 100.0).max(0.0)));
    let spent = used_credits.map(|v| round_currency((v / 100.0).max(0.0)));
    let balance = match (spend_limit, spent) {
        (Some(lim), Some(sp)) => Some(round_currency((lim - sp).max(0.0))),
        _ => None,
    };
    let spent_percent = utilization.map(clamp_percent).or_else(|| {
        match (spend_limit, spent) {
            (Some(lim), Some(sp)) if lim > 0.0 => Some(clamp_percent((sp / lim) * 100.0)),
            _ => None,
        }
    });
    let disabled_reason = if enabled {
        None
    } else {
        extra
            .get("disabled_reason")
            .and_then(Value::as_str)
            .map(|s| s.to_string())
    };
    Some(ClaudeExtraUsageBalance {
        balance,
        unit: "currency".to_string(),
        currency_code: "USD".to_string(),
        spent,
        spend_limit,
        spent_percent,
        enabled,
        disabled_reason,
        resets_at: None,
    })
}

fn map_claude_fable_weekly(data: &Value) -> Option<RateLimitWindow> {
    if let Some(limits) = data.get("limits").and_then(Value::as_array) {
        for limit in limits {
            let kind = limit.get("kind").and_then(Value::as_str);
            let percent = limit.get("percent").and_then(parse_finite_f64);
            let model_name = limit
                .get("scope")
                .and_then(|s| s.get("model"))
                .and_then(|m| m.get("display_name"))
                .and_then(Value::as_str)
                .map(|s| trim_js(s).to_ascii_lowercase());
            if kind == Some("weekly_scoped")
                && let Some(pct) = percent
                && model_name.as_deref() == Some("fable")
            {
                let input = ClaudeUsageWindowInput {
                    utilization: None,
                    used_percentage: Some(pct),
                    resets_at: limit.get("resets_at").cloned(),
                };
                if let Some(win) =
                    map_claude_usage_window(Some(&input), CLAUDE_WEEKLY_WINDOW_MINUTES)
                {
                    return Some(win);
                }
            }
        }
    }
    for key in ["fable_weekly", "fable_seven_day", "seven_day_fable"] {
        if let Some(val) = data.get(key)
            && let Ok(input) = serde_json::from_value::<ClaudeUsageWindowInput>(val.clone())
            && let Some(win) = map_claude_usage_window(Some(&input), CLAUDE_WEEKLY_WINDOW_MINUTES)
        {
            return Some(win);
        }
    }
    None
}

pub fn map_claude_oauth_usage(data: &Value, now_ms: i64) -> ClaudeOAuthUsageResult {
    let session = data
        .get("five_hour")
        .and_then(|v| serde_json::from_value::<ClaudeUsageWindowInput>(v.clone()).ok())
        .and_then(|input| map_claude_usage_window(Some(&input), CLAUDE_SESSION_WINDOW_MINUTES));
    let weekly = data
        .get("seven_day")
        .and_then(|v| serde_json::from_value::<ClaudeUsageWindowInput>(v.clone()).ok())
        .and_then(|input| map_claude_usage_window(Some(&input), CLAUDE_WEEKLY_WINDOW_MINUTES));
    let fable_weekly = map_claude_fable_weekly(data);
    let monthly = if session.is_some() || weekly.is_some() {
        None
    } else {
        map_claude_spend_limit_window(data)
    };
    let extra_usage = map_claude_extra_usage(data);
    ClaudeOAuthUsageResult {
        provider: "claude".to_string(),
        session,
        weekly,
        fable_weekly,
        monthly,
        extra_usage,
        updated_at: now_ms,
        error: None,
        status: "ok".to_string(),
    }
}

// --- B. Codex RPC / Backend Window Classification & Credit Mapping ---

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexRateWindowSnapshot {
    pub used_percent: Option<Value>,
    pub window_duration_mins: Option<Value>,
    pub resets_at: Option<Value>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexIndividualLimitSnapshot {
    pub remaining_percent: Option<Value>,
    pub resets_at: Option<Value>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexCreditsInput {
    pub has_credits: Option<bool>,
    pub unlimited: Option<bool>,
    pub balance: Option<Value>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexRateLimitWindowsSnapshot {
    pub primary: Option<CodexRateWindowSnapshot>,
    pub secondary: Option<CodexRateWindowSnapshot>,
    pub individual_limit: Option<CodexIndividualLimitSnapshot>,
    pub credits: Option<CodexCreditsInput>,
    pub plan_type: Option<Value>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClassifiedCodexWindows {
    pub session: Option<CodexRateWindowSnapshotExport>,
    pub weekly: Option<CodexRateWindowSnapshotExport>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexRateWindowSnapshotExport {
    pub used_percent: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub window_duration_mins: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resets_at: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexCreditBalance {
    pub balance: f64,
    pub unit: String,
    pub unlimited: bool,
    pub enabled: bool,
    pub disabled_reason: Option<String>,
    pub resets_at: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexResetCreditItem {
    pub status: String,
    pub expires_at: Option<i64>,
    pub granted_at: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RateLimitResetCredits {
    pub available_count: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total_earned_count: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub next_expires_at: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub credits: Option<Vec<CodexResetCreditItem>>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexProviderRateLimits {
    pub provider: String,
    pub session: Option<RateLimitWindow>,
    pub weekly: Option<RateLimitWindow>,
    pub monthly: Option<RateLimitWindow>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rate_limit_reset_credits: Option<Option<RateLimitResetCredits>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub extra_usage: Option<CodexCreditBalance>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub plan_type: Option<String>,
    pub updated_at: i64,
    pub error: Option<String>,
    pub status: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum CodexWindowKind {
    Session,
    Weekly,
}

fn mappable_codex_window(
    raw: Option<&CodexRateWindowSnapshot>,
) -> Option<CodexRateWindowSnapshotExport> {
    let raw = raw?;
    let used_percent = raw.used_percent.as_ref().and_then(parse_finite_f64)?;
    let window_duration_mins = raw.window_duration_mins.as_ref().and_then(parse_finite_f64);
    let resets_at = raw.resets_at.as_ref().and_then(parse_finite_f64);
    Some(CodexRateWindowSnapshotExport {
        used_percent,
        window_duration_mins,
        resets_at,
    })
}

fn classify_codex_window_duration(raw: &CodexRateWindowSnapshotExport) -> Option<CodexWindowKind> {
    let duration = raw.window_duration_mins?;
    if (duration - CODEX_SESSION_WINDOW_MINUTES as f64).abs()
        <= CODEX_WINDOW_DURATION_TOLERANCE_MINUTES
    {
        return Some(CodexWindowKind::Session);
    }
    if (duration - CODEX_WEEKLY_WINDOW_MINUTES as f64).abs()
        <= CODEX_WINDOW_DURATION_TOLERANCE_MINUTES
    {
        return Some(CodexWindowKind::Weekly);
    }
    None
}

pub fn classify_codex_rate_limit_windows(
    snapshot: Option<&CodexRateLimitWindowsSnapshot>,
) -> ClassifiedCodexWindows {
    let primary = snapshot.and_then(|s| mappable_codex_window(s.primary.as_ref()));
    let secondary = snapshot.and_then(|s| mappable_codex_window(s.secondary.as_ref()));

    let mut session: Option<CodexRateWindowSnapshotExport> = None;
    let mut weekly: Option<CodexRateWindowSnapshotExport> = None;

    for window in [&primary, &secondary].into_iter().flatten() {
        match classify_codex_window_duration(window) {
            Some(CodexWindowKind::Session) if session.is_none() => session = Some(window.clone()),
            Some(CodexWindowKind::Weekly) if weekly.is_none() => weekly = Some(window.clone()),
            _ => {}
        }
    }

    if session.is_none()
        && let Some(ref p) = primary
        && classify_codex_window_duration(p).is_none()
    {
        session = Some(p.clone());
    }
    if weekly.is_none()
        && let Some(ref s) = secondary
        && classify_codex_window_duration(s).is_none()
    {
        weekly = Some(s.clone());
    }

    ClassifiedCodexWindows { session, weekly }
}

pub fn map_codex_rate_limit_window(
    raw: Option<&CodexRateWindowSnapshotExport>,
    expected_window_minutes: u64,
) -> Option<RateLimitWindow> {
    let raw = raw?;
    if !raw.used_percent.is_finite() {
        return None;
    }
    let resets_at = raw
        .resets_at
        .filter(|v| v.is_finite() && *v > 0.0)
        .map(|secs| (secs * 1000.0) as i64);
    Some(RateLimitWindow {
        used_percent: clamp_percent(raw.used_percent),
        window_minutes: expected_window_minutes,
        resets_at,
        reset_description: None,
    })
}

pub fn map_codex_individual_limit_window(
    raw: Option<&CodexIndividualLimitSnapshot>,
) -> Option<RateLimitWindow> {
    let raw = raw?;
    let remaining = raw.remaining_percent.as_ref().and_then(parse_finite_f64)?;
    let resets_at = raw.resets_at.as_ref().and_then(parse_finite_f64);
    let snapshot = CodexRateWindowSnapshotExport {
        used_percent: 100.0 - remaining,
        window_duration_mins: None,
        resets_at,
    };
    map_codex_rate_limit_window(Some(&snapshot), CODEX_MONTHLY_WINDOW_MINUTES)
}

pub fn map_codex_credits(raw: Option<&CodexCreditsInput>) -> Option<CodexCreditBalance> {
    let raw = raw?;
    let has_credits = raw.has_credits == Some(true);
    let unlimited = raw.unlimited == Some(true);
    if !has_credits && !unlimited {
        return None;
    }
    let parsed = raw.balance.as_ref().and_then(parse_number_or_numeric_string);
    if parsed.is_none() && !unlimited {
        return None;
    }
    let balance = parsed.map(|v| v.max(0.0)).unwrap_or(0.0);
    Some(CodexCreditBalance {
        balance,
        unit: "credits".to_string(),
        unlimited,
        enabled: has_credits || unlimited,
        disabled_reason: None,
        resets_at: None,
    })
}

fn parse_credit_timestamp(value: Option<&Value>) -> Option<i64> {
    let val = value?;
    match val {
        Value::Number(n) => {
            let v = n.as_f64().filter(|x| x.is_finite())?;
            let ms = if v < 10_000_000_000.0 { v * 1000.0 } else { v };
            Some(ms as i64)
        }
        Value::String(s) => {
            let trimmed = trim_js(s);
            if trimmed.is_empty() {
                return None;
            }
            if let Ok(numeric) = trimmed.parse::<f64>()
                && numeric.is_finite()
            {
                let ms = if numeric < 10_000_000_000.0 {
                    numeric * 1000.0
                } else {
                    numeric
                };
                return Some(ms as i64);
            }
            parse_iso_timestamp_ms(trimmed)
        }
        _ => None,
    }
}

fn next_available_credit_expiry(credits: Option<&[CodexResetCreditItem]>) -> Option<i64> {
    credits?
        .iter()
        .filter(|c| c.status == "available")
        .filter_map(|c| c.expires_at)
        .min()
}

pub fn map_rpc_rate_limit_reset_credits(raw: Option<&Value>) -> Option<Option<RateLimitResetCredits>> {
    let val = raw?;
    if val.is_null() {
        return Some(None);
    }
    let available = val.get("availableCount").and_then(parse_finite_f64);
    let Some(available) = available else {
        return Some(None);
    };
    let credits = val
        .get("credits")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .map(|c| CodexResetCreditItem {
                    status: c
                        .get("status")
                        .and_then(Value::as_str)
                        .map(|s| s.to_ascii_lowercase())
                        .unwrap_or_else(|| "unknown".to_string()),
                    expires_at: parse_credit_timestamp(c.get("expiresAt")),
                    granted_at: parse_credit_timestamp(c.get("grantedAt")),
                })
                .collect::<Vec<_>>()
        });
    let total_earned_count = val
        .get("totalEarnedCount")
        .and_then(parse_finite_f64)
        .map(|v| v.max(0.0).floor() as u64);
    let next_expires_at = parse_credit_timestamp(val.get("nextExpiresAt"))
        .or_else(|| next_available_credit_expiry(credits.as_deref()));

    Some(Some(RateLimitResetCredits {
        available_count: available.max(0.0).floor() as u64,
        total_earned_count,
        next_expires_at,
        credits,
    }))
}

pub fn map_backend_rate_limit_reset_credits(
    raw: Option<&Value>,
) -> Option<Option<RateLimitResetCredits>> {
    let val = raw?;
    if val.is_null() {
        return Some(None);
    }
    let credits = val
        .get("credits")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .map(|c| CodexResetCreditItem {
                    status: c
                        .get("status")
                        .and_then(Value::as_str)
                        .map(|s| s.to_ascii_lowercase())
                        .unwrap_or_else(|| "unknown".to_string()),
                    expires_at: parse_credit_timestamp(c.get("expires_at")),
                    granted_at: parse_credit_timestamp(c.get("granted_at")),
                })
                .collect::<Vec<_>>()
        });
    let available = val
        .get("available_count")
        .and_then(parse_finite_f64)
        .or_else(|| {
            credits
                .as_ref()
                .map(|items| items.iter().filter(|c| c.status == "available").count() as f64)
        });
    let Some(available) = available else {
        return Some(None);
    };
    let total_earned_count = val
        .get("total_earned_count")
        .and_then(parse_finite_f64)
        .map(|v| v.max(0.0).floor() as u64);
    let next_expires_at = next_available_credit_expiry(credits.as_deref());

    Some(Some(RateLimitResetCredits {
        available_count: available.max(0.0).floor() as u64,
        total_earned_count,
        next_expires_at,
        credits,
    }))
}

pub fn map_codex_rpc_rate_limits(wrapper: &Value, now_ms: i64) -> CodexProviderRateLimits {
    let rate_limits_val = wrapper.get("rateLimits");
    let snapshot: Option<CodexRateLimitWindowsSnapshot> = rate_limits_val
        .and_then(|v| serde_json::from_value(v.clone()).ok());
    let classified = classify_codex_rate_limit_windows(snapshot.as_ref());
    let rate_limit_reset_credits =
        map_rpc_rate_limit_reset_credits(wrapper.get("rateLimitResetCredits"));
    let extra_usage = snapshot
        .as_ref()
        .and_then(|s| map_codex_credits(s.credits.as_ref()));
    let session =
        map_codex_rate_limit_window(classified.session.as_ref(), CODEX_SESSION_WINDOW_MINUTES);
    let weekly =
        map_codex_rate_limit_window(classified.weekly.as_ref(), CODEX_WEEKLY_WINDOW_MINUTES);
    let monthly = if session.is_some() || weekly.is_some() {
        None
    } else {
        snapshot
            .as_ref()
            .and_then(|s| map_codex_individual_limit_window(s.individual_limit.as_ref()))
    };
    let plan_type = snapshot
        .as_ref()
        .and_then(|s| s.plan_type.as_ref())
        .and_then(Value::as_str)
        .map(|s| s.to_string());

    CodexProviderRateLimits {
        provider: "codex".to_string(),
        session,
        weekly,
        monthly,
        rate_limit_reset_credits,
        extra_usage,
        plan_type,
        updated_at: now_ms,
        error: None,
        status: "ok".to_string(),
    }
}

fn backend_window_to_snapshot(raw: Option<&Value>) -> Option<CodexRateWindowSnapshot> {
    let raw = raw?;
    if !raw.is_object() {
        return None;
    }
    let limit_window_seconds = raw.get("limit_window_seconds").and_then(parse_finite_f64);
    let window_duration_mins = limit_window_seconds
        .filter(|s| *s > 0.0)
        .map(|s| Value::from((s / 60.0).ceil()));
    Some(CodexRateWindowSnapshot {
        used_percent: raw.get("used_percent").cloned(),
        window_duration_mins,
        resets_at: raw.get("reset_at").cloned(),
    })
}

fn snapshot_window_minutes(
    snapshot: Option<&CodexRateWindowSnapshotExport>,
    fallback_window_minutes: u64,
) -> u64 {
    match snapshot.and_then(|s| s.window_duration_mins) {
        Some(d) if d.is_finite() && d > 0.0 => d as u64,
        _ => fallback_window_minutes,
    }
}

pub fn map_codex_backend_usage(payload: &Value, now_ms: i64) -> Option<CodexProviderRateLimits> {
    let plan_type = payload.get("plan_type").and_then(Value::as_str)?;
    let rate_limit = payload.get("rate_limit");
    let snapshot = CodexRateLimitWindowsSnapshot {
        primary: backend_window_to_snapshot(rate_limit.and_then(|r| r.get("primary_window"))),
        secondary: backend_window_to_snapshot(rate_limit.and_then(|r| r.get("secondary_window"))),
        individual_limit: None,
        credits: None,
        plan_type: None,
    };
    let classified = classify_codex_rate_limit_windows(Some(&snapshot));
    let session = map_codex_rate_limit_window(
        classified.session.as_ref(),
        snapshot_window_minutes(classified.session.as_ref(), CODEX_SESSION_WINDOW_MINUTES),
    );
    let weekly = map_codex_rate_limit_window(
        classified.weekly.as_ref(),
        snapshot_window_minutes(classified.weekly.as_ref(), CODEX_WEEKLY_WINDOW_MINUTES),
    );
    let individual_limit = payload
        .get("spend_control")
        .and_then(|sc| sc.get("individual_limit"));
    let monthly = if session.is_some() || weekly.is_some() {
        None
    } else {
        let ind_snap = individual_limit.map(|il| CodexIndividualLimitSnapshot {
            remaining_percent: il.get("remaining_percent").cloned(),
            resets_at: il.get("reset_at").cloned(),
        });
        map_codex_individual_limit_window(ind_snap.as_ref())
    };
    let rate_limit_reset_credits = payload.get("rate_limit_reset_credits").map(|raw| {
        map_backend_rate_limit_reset_credits(Some(raw))
            .flatten()
    });

    Some(CodexProviderRateLimits {
        provider: "codex".to_string(),
        session,
        weekly,
        monthly,
        rate_limit_reset_credits,
        extra_usage: None,
        plan_type: Some(plan_type.to_string()),
        updated_at: now_ms,
        error: None,
        status: "ok".to_string(),
    })
}

// --- C. MiniMax Model Filtering, Status 1004 & Secret Redaction ---

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MiniMaxUsageSnapshot {
    pub model_name: String,
    pub session: RateLimitWindow,
    pub weekly: Option<RateLimitWindow>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MiniMaxUsageMetadata {
    pub source: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub failure_kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub credential_source: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MiniMaxRateLimits {
    pub provider: String,
    pub session: Option<RateLimitWindow>,
    pub weekly: Option<RateLimitWindow>,
    pub updated_at: i64,
    pub error: Option<String>,
    pub status: String,
    pub usage_metadata: MiniMaxUsageMetadata,
}

fn redact_cookie_header_lines(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    while i < bytes.len() {
        if i + 7 <= bytes.len() && input[i..].get(..7).is_some_and(|p| p.eq_ignore_ascii_case("cookie:")) {
            out.push_str("Cookie: [REDACTED]");
            i += 7;
            while i < bytes.len() && bytes[i] != b'\n' && bytes[i] != b'\r' {
                i += 1;
            }
            continue;
        }
        let ch = input[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn redact_named_cookie_tokens(input: &str, name: &str) -> String {
    let mut current = input.to_string();
    // 1. `<name>=([^;\s]+)`
    let eq_pattern = format!("{name}=");
    let mut out = String::with_capacity(current.len());
    let mut pos = 0;
    while let Some(idx) = current[pos..].find(&eq_pattern) {
        let abs = pos + idx;
        out.push_str(&current[pos..abs]);
        out.push_str(&eq_pattern);
        let val_start = abs + eq_pattern.len();
        let mut val_end = val_start;
        for (off, ch) in current[val_start..].char_indices() {
            if ch == ';' || ch.is_whitespace() {
                break;
            }
            val_end = val_start + off + ch.len_utf8();
        }
        if val_end > val_start {
            out.push_str("[REDACTED]");
            pos = val_end;
        } else {
            pos = val_start;
        }
    }
    out.push_str(&current[pos..]);
    current = out;

    // 2. `<name>\s*:\s*["'][^"']+["']`
    let mut out2 = String::with_capacity(current.len());
    let mut pos2 = 0;
    while let Some(idx) = current[pos2..].find(name) {
        let abs = pos2 + idx;
        let after_name = abs + name.len();
        let mut cursor = after_name;
        while let Some(ch) = current[cursor..].chars().next() {
            if ch.is_whitespace() {
                cursor += ch.len_utf8();
            } else {
                break;
            }
        }
        if current[cursor..].starts_with(':') {
            cursor += 1;
            while let Some(ch) = current[cursor..].chars().next() {
                if ch.is_whitespace() {
                    cursor += ch.len_utf8();
                } else {
                    break;
                }
            }
            if let Some(quote) = current[cursor..].chars().next()
                && (quote == '"' || quote == '\'')
            {
                let val_start = cursor + 1;
                if let Some(rel_end) = current[val_start..].find(['"', '\''])
                    && rel_end > 0
                {
                    out2.push_str(&current[pos2..abs]);
                    out2.push_str(name);
                    out2.push_str(":[REDACTED]");
                    pos2 = val_start + rel_end + 1;
                    continue;
                }
            }
        }
        out2.push_str(&current[pos2..after_name]);
        pos2 = after_name;
    }
    out2.push_str(&current[pos2..]);
    out2
}

pub fn redact_minimax_secret(value: &str) -> String {
    let mut redacted = redact_cookie_header_lines(value);
    for name in SENSITIVE_MINIMAX_COOKIE_NAMES {
        redacted = redact_named_cookie_tokens(&redacted, name);
    }
    redacted
}

pub fn parse_minimax_models(models: Option<&Value>) -> Vec<String> {
    match models {
        Some(Value::Array(arr)) => {
            let parsed: Vec<String> = arr
                .iter()
                .filter_map(Value::as_str)
                .map(|s| trim_js(s).to_string())
                .filter(|s| !s.is_empty())
                .collect();
            if parsed.is_empty() {
                vec!["general".to_string()]
            } else {
                parsed
            }
        }
        Some(Value::String(s)) => {
            let parsed: Vec<String> = s
                .split(',')
                .map(|part| trim_js(part).to_string())
                .filter(|part| !part.is_empty())
                .collect();
            if parsed.is_empty() {
                vec!["general".to_string()]
            } else {
                parsed
            }
        }
        _ => vec!["general".to_string()],
    }
}

pub fn parse_minimax_usage_item(value: &Value, now_ms: i64) -> Option<MiniMaxUsageSnapshot> {
    if !value.is_object() {
        return None;
    }
    let model_name = value.get("model_name").and_then(Value::as_str)?;
    if model_name.is_empty() {
        return None;
    }
    let remaining_percent = value
        .get("current_interval_remaining_percent")
        .and_then(parse_number_or_numeric_string)?;
    let _start_time = value
        .get("start_time")
        .and_then(parse_number_or_numeric_string)?;
    let end_time = value
        .get("end_time")
        .and_then(parse_number_or_numeric_string)?;

    let session = RateLimitWindow {
        used_percent: clamp_rounded_percent(100.0 - remaining_percent),
        window_minutes: MINIMAX_SESSION_WINDOW_MINUTES,
        resets_at: Some(end_time as i64),
        reset_description: None,
    };
    let weekly = value
        .get("current_weekly_remaining_percent")
        .and_then(parse_number_or_numeric_string)
        .map(|weekly_remaining| {
            let weekly_remains_ms = value
                .get("weekly_remains_time")
                .and_then(parse_number_or_numeric_string);
            RateLimitWindow {
                used_percent: clamp_rounded_percent(100.0 - weekly_remaining),
                window_minutes: MINIMAX_WEEKLY_WINDOW_MINUTES,
                resets_at: weekly_remains_ms.map(|ms| now_ms + (ms as i64)),
                reset_description: None,
            }
        });

    Some(MiniMaxUsageSnapshot {
        model_name: model_name.to_string(),
        session,
        weekly,
    })
}

pub fn select_minimax_snapshot(
    snapshots: &[MiniMaxUsageSnapshot],
    preferred_models: &[String],
) -> Option<MiniMaxUsageSnapshot> {
    for model in preferred_models {
        if let Some(found) = snapshots.iter().find(|s| &s.model_name == model) {
            return Some(found.clone());
        }
    }
    if snapshots.len() == 1 {
        snapshots.first().cloned()
    } else {
        None
    }
}

fn make_minimax_error(
    error: String,
    failure_kind: &str,
    credential_source: Option<&str>,
    now_ms: i64,
) -> MiniMaxRateLimits {
    MiniMaxRateLimits {
        provider: "minimax".to_string(),
        session: None,
        weekly: None,
        updated_at: now_ms,
        error: Some(error),
        status: "error".to_string(),
        usage_metadata: MiniMaxUsageMetadata {
            source: "web".to_string(),
            failure_kind: Some(failure_kind.to_string()),
            credential_source: credential_source.map(|s| s.to_string()),
        },
    }
}

pub fn parse_minimax_usage_payload(
    body_text: &str,
    transport: &str,
    models: Option<&Value>,
    now_ms: i64,
) -> MiniMaxRateLimits {
    if body_text.len() > MAX_QUOTA_PAYLOAD_BYTES {
        return make_minimax_error(
            "Invalid MiniMax usage response".to_string(),
            "parse",
            None,
            now_ms,
        );
    }
    let payload: Value = match serde_json::from_str::<Value>(body_text) {
        Ok(val) if val.is_object() => val,
        Ok(_) => {
            return make_minimax_error(
                "Invalid MiniMax usage response".to_string(),
                "parse",
                None,
                now_ms,
            );
        }
        Err(err) => {
            return make_minimax_error(
                redact_minimax_secret(&err.to_string()),
                "parse",
                None,
                now_ms,
            );
        }
    };

    if let Some(base_resp) = payload.get("base_resp")
        && let Some(status_code) = base_resp.get("status_code")
        && !status_code.is_null()
    {
        let is_zero = status_code.as_i64() == Some(0) || status_code.as_f64() == Some(0.0);
        if !is_zero {
            let is_unauth = status_code.as_i64() == Some(MINIMAX_UNAUTHENTICATED_STATUS_CODE)
                || status_code.as_f64() == Some(MINIMAX_UNAUTHENTICATED_STATUS_CODE as f64);
            if is_unauth {
                let uses_api_key = transport == "api-key";
                return make_minimax_error(
                    format!(
                        "MiniMax {} expired. Replace it in Settings.",
                        if uses_api_key {
                            "API key"
                        } else {
                            "session cookie"
                        }
                    ),
                    "stale-token",
                    Some(if uses_api_key {
                        "api-key"
                    } else {
                        "session-cookie"
                    }),
                    now_ms,
                );
            }
            let message = base_resp
                .get("status_msg")
                .and_then(Value::as_str)
                .unwrap_or("MiniMax returned an error");
            return make_minimax_error(
                redact_minimax_secret(message),
                "usage-unavailable",
                None,
                now_ms,
            );
        }
    }

    let raw_items = payload
        .get("model_remains")
        .and_then(Value::as_array)
        .map(|arr| arr.as_slice())
        .unwrap_or(&[]);
    let snapshots: Vec<MiniMaxUsageSnapshot> = raw_items
        .iter()
        .take(MAX_MINIMAX_MODEL_REMAINS)
        .filter_map(|item| parse_minimax_usage_item(item, now_ms))
        .collect();
    let preferred = parse_minimax_models(models);
    let Some(selected) = select_minimax_snapshot(&snapshots, &preferred) else {
        return make_minimax_error(
            "MiniMax usage data for the configured model was not found".to_string(),
            "usage-unavailable",
            None,
            now_ms,
        );
    };

    MiniMaxRateLimits {
        provider: "minimax".to_string(),
        session: Some(selected.session),
        weekly: selected.weekly,
        updated_at: now_ms,
        error: None,
        status: "ok".to_string(),
        usage_metadata: MiniMaxUsageMetadata {
            source: "web".to_string(),
            failure_kind: None,
            credential_source: None,
        },
    }
}

// --- D. Multi-Account Refresh Cooldown & Retry-After Scheduling ---

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderRefreshInput {
    pub provider: String,
    pub status: Option<String>,
    pub checked_at_ms: Option<i64>,
    pub retry_at_ms: Option<i64>,
    pub failure_kind: Option<String>,
    pub failure_streak: u32,
    pub last_failure_retry_at_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ActiveWindowRefreshPlan {
    None,
    Full,
    Providers { providers: Vec<String> },
}

pub fn is_retry_after_active(retry_at_ms: Option<i64>, now_ms: i64) -> bool {
    retry_at_ms.is_some_and(|t| t > now_ms)
}

fn is_individually_refreshable_provider(provider: &str) -> bool {
    matches!(provider, "claude" | "codex" | "grok" | "antigravity")
}

pub fn failure_retry_due(
    provider: &str,
    failure_streak: u32,
    last_retry_at_ms: i64,
    now_ms: i64,
) -> bool {
    let throttle_ms = if is_individually_refreshable_provider(provider) {
        let shift = failure_streak.saturating_sub(1).min(30);
        let backoff = ACTIVE_FAILURE_REFETCH_MS.saturating_mul(1_i64 << shift);
        backoff.min(MAX_ACTIVE_FAILURE_REFETCH_MS)
    } else {
        MIN_REFETCH_MS
    };
    now_ms - last_retry_at_ms >= throttle_ms
}

pub fn plan_active_window_refresh(
    providers: &[ProviderRefreshInput],
    now_ms: i64,
) -> ActiveWindowRefreshPlan {
    let mut retryable_failures = Vec::new();
    for entry in providers.iter().take(MAX_PROVIDER_STATES) {
        let status = entry.status.as_deref();
        if status.is_none() || matches!(status, Some("idle" | "fetching")) {
            return ActiveWindowRefreshPlan::Full;
        }
        if matches!(status, Some("ok" | "unavailable")) {
            let should_skip = (entry.provider == "claude"
                && is_retry_after_active(entry.retry_at_ms, now_ms))
                || (entry.provider == "antigravity"
                    && status == Some("unavailable")
                    && entry.failure_kind.as_deref() == Some("no-subscription"));
            if should_skip {
                continue;
            }
            if entry
                .checked_at_ms
                .is_none_or(|checked_at| now_ms - checked_at >= MIN_REFETCH_MS)
            {
                return ActiveWindowRefreshPlan::Full;
            }
            continue;
        }
        if status == Some("error") {
            if is_retry_after_active(entry.retry_at_ms, now_ms) {
                continue;
            }
            if failure_retry_due(
                &entry.provider,
                entry.failure_streak,
                entry.last_failure_retry_at_ms,
                now_ms,
            ) {
                retryable_failures.push(entry.provider.clone());
            }
        }
    }
    if retryable_failures.is_empty() {
        ActiveWindowRefreshPlan::None
    } else {
        ActiveWindowRefreshPlan::Providers {
            providers: retryable_failures,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InactiveAccountScheduleInput {
    pub id: String,
    pub retry_at_ms: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InactiveAccountsRefreshDecision {
    pub should_fetch: bool,
    pub eligible_account_ids: Vec<String>,
    pub next_eligible_at_ms: Option<i64>,
}

pub fn evaluate_inactive_accounts_refresh(
    accounts: &[InactiveAccountScheduleInput],
    last_fetch_at_ms: i64,
    in_flight: bool,
    force: bool,
    now_ms: i64,
) -> InactiveAccountsRefreshDecision {
    if !force && now_ms - last_fetch_at_ms < INACTIVE_FETCH_DEBOUNCE_MS {
        return InactiveAccountsRefreshDecision {
            should_fetch: false,
            eligible_account_ids: Vec::new(),
            next_eligible_at_ms: Some(last_fetch_at_ms + INACTIVE_FETCH_DEBOUNCE_MS),
        };
    }
    if in_flight {
        return InactiveAccountsRefreshDecision {
            should_fetch: false,
            eligible_account_ids: Vec::new(),
            next_eligible_at_ms: None,
        };
    }
    let mut eligible = Vec::new();
    let mut next_retry: Option<i64> = None;
    for account in accounts.iter().take(MAX_INACTIVE_ACCOUNTS) {
        if !force && is_retry_after_active(account.retry_at_ms, now_ms) {
            if let Some(t) = account.retry_at_ms {
                next_retry = Some(match next_retry {
                    Some(prev) => prev.min(t),
                    None => t,
                });
            }
            continue;
        }
        eligible.push(account.id.clone());
    }
    InactiveAccountsRefreshDecision {
        should_fetch: !eligible.is_empty(),
        eligible_account_ids: eligible,
        next_eligible_at_ms: next_retry,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn claude_same_window_tolerance_and_monotonic_stale_detection() {
        let prev = RateLimitWindow {
            used_percent: 42.0,
            window_minutes: 300,
            resets_at: Some(2_000_000_000_000),
            reset_description: None,
        };
        let now = 1_999_999_000_000;

        // Within 60s tolerance and lower usedPercent => stale (anti-rollback).
        let lower_within_60s = RateLimitWindow {
            used_percent: 40.0,
            window_minutes: 300,
            resets_at: Some(2_000_000_060_000),
            reset_description: None,
        };
        assert!(is_same_claude_usage_reset(
            prev.resets_at,
            lower_within_60s.resets_at
        ));
        assert!(is_stale_claude_usage_window(
            Some(&prev),
            &lower_within_60s,
            now
        ));

        // Higher usedPercent within 60s tolerance => not stale (monotonic growth).
        let higher_within_60s = RateLimitWindow {
            used_percent: 45.0,
            window_minutes: 300,
            resets_at: Some(2_000_000_050_000),
            reset_description: None,
        };
        assert!(!is_stale_claude_usage_window(
            Some(&prev),
            &higher_within_60s,
            now
        ));

        // Older reset beyond 60s tolerance => stale.
        let older_reset = RateLimitWindow {
            used_percent: 90.0,
            window_minutes: 300,
            resets_at: Some(2_000_000_000_000 - 60_001),
            reset_description: None,
        };
        assert!(is_stale_claude_usage_window(Some(&prev), &older_reset, now));

        // Past previous reset => never stale.
        assert!(!is_stale_claude_usage_window(
            Some(&prev),
            &lower_within_60s,
            2_000_000_000_000
        ));
    }

    #[test]
    fn codex_window_classification_and_credit_mapping() {
        let rpc = json!({
            "rateLimits": {
                "primary": { "usedPercent": 35, "windowDurationMins": 10079, "resetsAt": 1790000000 },
                "secondary": { "usedPercent": 12.5, "windowDurationMins": 301, "resetsAt": 1789900000 },
                "credits": { "hasCredits": true, "unlimited": false, "balance": "14.5" },
                "planType": "pro"
            },
            "rateLimitResetCredits": {
                "availableCount": 2,
                "totalEarnedCount": 5,
                "credits": [{ "status": "Available", "expiresAt": 1791000000 }]
            }
        });
        let mapped = map_codex_rpc_rate_limits(&rpc, 1234);
        assert_eq!(mapped.session.as_ref().unwrap().used_percent, 12.5);
        assert_eq!(mapped.session.as_ref().unwrap().window_minutes, 300);
        assert_eq!(mapped.weekly.as_ref().unwrap().used_percent, 35.0);
        assert_eq!(mapped.weekly.as_ref().unwrap().window_minutes, 10080);
        assert_eq!(mapped.monthly, None);
        assert_eq!(mapped.extra_usage.as_ref().unwrap().balance, 14.5);
        assert_eq!(
            mapped
                .rate_limit_reset_credits
                .as_ref()
                .unwrap()
                .as_ref()
                .unwrap()
                .available_count,
            2
        );
    }

    #[test]
    fn minimax_status_1004_model_selection_and_redaction() {
        let expired = json!({ "base_resp": { "status_code": 1004, "status_msg": "cookie expired" } }).to_string();
        let res = parse_minimax_usage_payload(&expired, "session-cookie", None, 1000);
        assert_eq!(res.status, "error");
        assert_eq!(res.usage_metadata.failure_kind.as_deref(), Some("stale-token"));
        assert_eq!(
            res.usage_metadata.credential_source.as_deref(),
            Some("session-cookie")
        );

        let redacted = redact_minimax_secret("Cookie: _token=secret123; _abck=xyz\n_token : 'abc'");
        assert_eq!(redacted, "Cookie: [REDACTED]\n_token:[REDACTED]");

        let ok_payload = json!({
            "base_resp": { "status_code": 0 },
            "model_remains": [
                {
                    "model_name": "MiniMax-M1",
                    "current_interval_remaining_percent": 39.5,
                    "start_time": 1000,
                    "end_time": 2000,
                    "current_weekly_remaining_percent": 80,
                    "weekly_remains_time": 5000
                }
            ]
        })
        .to_string();
        let ok = parse_minimax_usage_payload(&ok_payload, "api-key", Some(&json!(["MiniMax-M1"])), 1000);
        assert_eq!(ok.status, "ok");
        assert_eq!(ok.session.as_ref().unwrap().used_percent, 61.0);
        assert_eq!(ok.weekly.as_ref().unwrap().resets_at, Some(6000));
    }

    #[test]
    fn multi_account_cooldown_and_retry_after_scheduling() {
        let now = 200_000;
        let providers = vec![
            ProviderRefreshInput {
                provider: "claude".to_string(),
                status: Some("error".to_string()),
                checked_at_ms: Some(now - 40_000),
                retry_at_ms: Some(now + 15_000), // active Retry-After
                failure_kind: Some("rate-limited".to_string()),
                failure_streak: 1,
                last_failure_retry_at_ms: now - 40_000,
            },
            ProviderRefreshInput {
                provider: "codex".to_string(),
                status: Some("error".to_string()),
                checked_at_ms: Some(now - 40_000),
                retry_at_ms: None,
                failure_kind: Some("network".to_string()),
                failure_streak: 2, // 60s backoff
                last_failure_retry_at_ms: now - 45_000,
            },
            ProviderRefreshInput {
                provider: "grok".to_string(),
                status: Some("error".to_string()),
                checked_at_ms: Some(now - 40_000),
                retry_at_ms: None,
                failure_kind: Some("network".to_string()),
                failure_streak: 1, // 30s backoff
                last_failure_retry_at_ms: now - 35_000,
            },
        ];
        assert_eq!(
            plan_active_window_refresh(&providers, now),
            ActiveWindowRefreshPlan::Providers {
                providers: vec!["grok".to_string()]
            }
        );

        let inactive = vec![
            InactiveAccountScheduleInput {
                id: "acc-1".to_string(),
                retry_at_ms: Some(now + 5_000),
            },
            InactiveAccountScheduleInput {
                id: "acc-2".to_string(),
                retry_at_ms: None,
            },
        ];
        let debounced = evaluate_inactive_accounts_refresh(&inactive, now - 30_000, false, false, now);
        assert!(!debounced.should_fetch);
        assert_eq!(debounced.next_eligible_at_ms, Some(now + 30_000));

        let ready = evaluate_inactive_accounts_refresh(&inactive, now - 60_000, false, false, now);
        assert!(ready.should_fetch);
        assert_eq!(ready.eligible_account_ids, vec!["acc-2".to_string()]);
        assert_eq!(ready.next_eligible_at_ms, Some(now + 5_000));
    }
}
