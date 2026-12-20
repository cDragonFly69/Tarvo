// Rust port of Antigravity model ID resolution and usage data types.
// Preserves semantics ported from pingdotgg/t3code@734ca3feeb356a3525439d52c8890bd5cee7f3b7 (MIT).

use serde::{Deserialize, Serialize, Serializer};
use std::collections::BTreeMap;

pub(crate) fn serialize_js_number<S: Serializer>(
    value: &f64,
    serializer: S,
) -> Result<S::Ok, S::Error> {
    if value.is_finite()
        && value.fract() == 0.0
        && *value >= -9_007_199_254_740_991.0
        && *value <= 9_007_199_254_740_991.0
    {
        serializer.serialize_i64(*value as i64)
    } else {
        serializer.serialize_f64(*value)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AntigravityTokenTotals {
    pub uncached_input_tokens: u64,
    pub cached_input_tokens: u64,
    pub cache_creation_tokens: u64,
    pub output_tokens: u64,
    pub reasoning_tokens: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AntigravityUsageRecord {
    pub provider: String,
    pub session_id: String,
    #[serde(serialize_with = "serialize_js_number")]
    pub timestamp_ms: f64,
    pub model: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rate_model: Option<String>,
    pub totals: AntigravityTokenTotals,
    pub reported_cost_usd: Option<f64>,
    pub speed: String,
    pub dedupe_key: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageCandidate {
    pub record: AntigravityUsageRecord,
    pub model_id: u64,
    pub model_quality: u8,
    pub keys: Vec<String>,
    pub timestamp_quality: u8,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AntigravityDatabaseData {
    pub candidates: Vec<UsageCandidate>,
    pub models: Vec<(u64, Option<String>)>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AntigravityUsageFile {
    pub root: String,
    pub path: String,
    pub records: Vec<AntigravityUsageRecord>,
}

pub fn antigravity_model_id_fallback(id: u64) -> Option<&'static str> {
    match id {
        246 => Some("gemini-2.5-pro"),
        312 => Some("gemini-2.5-flash"),
        313 | 329 => Some("gemini-2.5-flash-thinking"),
        330 => Some("gemini-2.5-flash-lite"),
        281 | 282 => Some("claude-sonnet-4"),
        290 | 291 => Some("claude-opus-4"),
        333 | 334 => Some("claude-sonnet-4-5"),
        340 | 341 => Some("claude-haiku-4-5"),
        342 => Some("gpt-oss-120b-medium"),
        1026 => Some("claude-opus-4-6"),
        1035 => Some("claude-sonnet-4-6"),
        1016 | 1036 | 1037 => Some("gemini-3.1-pro"),
        1018 | 1084 | 1047 => Some("gemini-3-flash-preview"),
        1020 => Some("gemini-3.5-flash-medium"),
        1021 => Some("gemini-3.1-flash-image"),
        1050 => Some("gemini-3.1-flash-lite"),
        1071 => Some("gemini-3.6-flash-high"),
        1072 => Some("gemini-3.6-flash-medium"),
        1073 => Some("gemini-3.6-flash-low"),
        1132 | 1133 => Some("gemini-3.5-flash-high"),
        1187 => Some("gemini-3.5-flash-extra-low"),
        1196 | 1266 => Some("gemini-3.6-flash"),
        1298 => Some("gemini-3.7-flash-high"),
        1299 => Some("gemini-3.7-flash-medium"),
        1300 => Some("gemini-3.7-flash-low"),
        1301 => Some("gemini-3.7-flash-tiered"),
        1318 => Some("gemini-3.8-flash-high"),
        1319 => Some("gemini-3.8-flash-medium"),
        1320 => Some("gemini-3.8-flash-low"),
        1322 => Some("gemini-3.8-flash-tiered"),
        1402 => Some("claude-opus-5-5"),
        1417..=1419 => Some("gemini-4-argon"),
        1427 | 1437 => Some("gemini-4-carbon"),
        1525..=1527 => Some("gemini-4-hydrogen"),
        1532 | 1533 => Some("gemini-4-neon"),
        1537 => Some("gemini-pro-orchestrator-neon"),
        1667 => Some("gemini-pro-orchestrator"),
        1669 => Some("gemini-4-hydrogen-orchestrator"),
        1681 => Some("gemini-pro-orchestrator-argon"),
        _ => None,
    }
}

fn is_gemini_3_flash_alias(model: &str) -> bool {
    matches!(
        model,
        "gemini-3-flash-agent"
            | "gemini-3-flash-agent-a"
            | "gemini-3-flash-agent-b"
            | "gemini-3-flash-a"
            | "gemini-3-flash-b"
    )
}

pub fn antigravity_rate_model(model: &str) -> String {
    const SUFFIXES: &[&str] = &[
        "-extra-low",
        "-low",
        "-medium",
        "-high",
        "-tiered",
        "-control",
        "-thinking",
        "-agent",
        "-orchestrator",
        "-trial",
        "-n",
        "-r",
    ];
    let base = SUFFIXES
        .iter()
        .find_map(|suffix| model.strip_suffix(suffix))
        .unwrap_or(model);
    if is_gemini_3_flash_alias(model) {
        "gemini-3.5-flash".to_string()
    } else if model == "gemini-3.7-flash-safety-le" {
        "gemini-3.7-flash".to_string()
    } else if model == "gemini-pro-orchestrator-neon" {
        "gemini-4-neon".to_string()
    } else if model == "gemini-pro-orchestrator-argon" || model == "gemini-pro-orchestrator-g1-pro"
    {
        "gemini-4-argon".to_string()
    } else if model == "gemini-pro-orchestrator" {
        "gemini-4-carbon".to_string()
    } else if base == "gemini-3-flash" {
        "gemini-3-flash-preview".to_string()
    } else {
        base.to_string()
    }
}

pub fn with_antigravity_rate_model(record: &mut AntigravityUsageRecord) {
    let rate_model = antigravity_rate_model(&record.model);
    if rate_model == record.model {
        record.rate_model = None;
    } else {
        record.rate_model = Some(rate_model);
    }
}

pub fn is_concrete_antigravity_model(model: &str) -> bool {
    if is_gemini_3_flash_alias(model) {
        return false;
    }
    if let Some(rest) = model.strip_prefix("gemini-") {
        return rest.as_bytes().first().is_some_and(u8::is_ascii_digit);
    }
    if let Some(rest) = model.strip_prefix("claude-") {
        for family in ["sonnet-", "opus-", "haiku-"] {
            if let Some(after) = rest.strip_prefix(family) {
                return after.as_bytes().first().is_some_and(u8::is_ascii_digit);
            }
        }
        return false;
    }
    model.starts_with("gpt-")
}

pub fn normalize_model_name(name: &str) -> String {
    if name.is_empty() {
        return String::new();
    }
    let lowered = name.to_lowercase();
    let paren_replaced = replace_trailing_parens(&lowered);
    let collapsed = collapse_whitespace_to_hyphen(&paren_replaced);
    if let Some(rest) = collapsed.strip_prefix("claude-") {
        if let Some(reordered) = reorder_claude_version(rest) {
            return reordered.replace('.', "-");
        }
        return collapsed.replace('.', "-");
    }
    collapsed
}

fn replace_trailing_parens(input: &str) -> String {
    let trimmed_end = input.trim_end_matches(char::is_whitespace);
    let Some(before_close) = trimmed_end.strip_suffix(')') else {
        return input.to_string();
    };
    let Some(open_pos) = before_close.rfind('(') else {
        return input.to_string();
    };
    let inner = &before_close[open_pos + 1..];
    if inner.contains(')') {
        return input.to_string();
    }
    let prefix = before_close[..open_pos].trim_end_matches(char::is_whitespace);
    let mut out = String::with_capacity(prefix.len() + 1 + inner.len());
    out.push_str(prefix);
    out.push('-');
    out.push_str(inner);
    out
}

fn collapse_whitespace_to_hyphen(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut in_ws = false;
    for ch in input.chars() {
        if ch.is_whitespace() {
            if !in_ws {
                out.push('-');
                in_ws = true;
            }
        } else {
            out.push(ch);
            in_ws = false;
        }
    }
    out
}

fn reorder_claude_version(rest: &str) -> Option<String> {
    let bytes = rest.as_bytes();
    let mut i = 0;
    while i < bytes.len() && bytes[i].is_ascii_digit() {
        i += 1;
    }
    if i == 0 {
        return None;
    }
    if i < bytes.len() && bytes[i] == b'.' {
        let dot = i;
        i += 1;
        let frac_start = i;
        while i < bytes.len() && bytes[i].is_ascii_digit() {
            i += 1;
        }
        if i == frac_start {
            i = dot;
        }
    }
    let version = &rest[..i];
    let after_version = rest.get(i..)?.strip_prefix('-')?;
    for family in ["sonnet", "opus", "haiku"] {
        if let Some(tail) = after_version.strip_prefix(family) {
            return Some(format!("claude-{family}-{version}{tail}"));
        }
    }
    None
}

pub fn remember_antigravity_model(
    models: &mut BTreeMap<u64, Option<String>>,
    id: u64,
    model: Option<&str>,
) {
    match models.get(&id) {
        None => {
            models.insert(id, model.map(ToOwned::to_owned));
        }
        Some(previous) => {
            let prev_ref = previous.as_deref();
            if prev_ref != model {
                let conflict = match (prev_ref, model) {
                    (Some(p), Some(m)) => antigravity_rate_model(p) != antigravity_rate_model(m),
                    _ => true,
                };
                if conflict {
                    models.insert(id, None);
                }
            }
        }
    }
}
