//! Domain 7.4: Provider protocol adaptation, request parameter normalization, and
//! pure in-memory structured response frame encoding/decoding.
//!
//! Covers Antigravity, Claude, Codex, DeepSeek, and OpenCode with strict bounded capacity
//! limits (BUG-001) and JS-compatible whitespace semantics (BUG-006). Never performs HTTP
//! requests, spawns child processes, or touches OS keychains/credentials.

use crate::antigravity_models::{
    antigravity_model_id_fallback, antigravity_rate_model, compose_antigravity_launch_model,
    normalize_model_name, split_antigravity_model_level,
};
use crate::model_catalog::{ModelOption, OptionChoice};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, HashSet};

pub const MAX_PROTOCOL_PAYLOAD_BYTES: usize = 4 * 1024 * 1024;
pub const MAX_PROTOCOL_MODELS: usize = 2048;
pub const MAX_PROTOCOL_DELTAS: usize = 4096;
pub const MAX_PROTOCOL_EFFORTS: usize = 16;
pub const MAX_PROTOCOL_SERVICE_TIERS: usize = 32;
pub const MAX_PROTOCOL_STOP_SEQUENCES: usize = 32;
pub const MAX_PROTOCOL_NAME_LEN: usize = 1024;
pub const MAX_CC_SWITCH_MODEL_ID_LEN: usize = 512;
pub const MAX_CC_SWITCH_DISPLAY_NAME_LEN: usize = 512;

pub const STANDARD_SERVICE_TIER: &str = "default";

const RANKED_THINKING_LEVELS: &[&str] = &[
    "off", "minimal", "low", "medium", "high", "xhigh", "max",
];

const DEEPSEEK_ANTHROPIC_MODELS: &[&str] = &["deepseek-flash", "deepseek-v4-pro"];
const DEEPSEEK_ANTHROPIC_EFFORTS: &[&str] = &["low", "high", "max"];

const GEMINI_CONTENT_FILTER_REASONS: &[&str] = &[
    "SAFETY",
    "RECITATION",
    "BLOCKLIST",
    "PROHIBITED_CONTENT",
    "SPII",
    "IMAGE_SAFETY",
];

/// Matches ECMAScript `String.prototype.trim()` whitespace (excludes U+0085 NEL, per BUG-006).
fn is_js_whitespace(ch: char) -> bool {
    matches!(
        ch,
        '\u{0009}'..='\u{000D}'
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

fn has_ascii_control(s: &str) -> bool {
    s.chars().any(|c| (c as u32) < 32 || (c as u32) == 127)
}

fn has_unicode_control(s: &str) -> bool {
    s.chars().any(char::is_control)
}

fn effort_rank(level: &str) -> Option<usize> {
    let normalized = if level == "none" { "off" } else { level };
    RANKED_THINKING_LEVELS
        .iter()
        .position(|&candidate| candidate == normalized)
}

fn effort_display_label(value: &str) -> String {
    match value {
        "xhigh" => "Extra high".to_string(),
        "minimal" => "Minimal".to_string(),
        other => {
            let mut chars = other.chars();
            match chars.next() {
                None => String::new(),
                Some(first) => format!("{}{}", first.to_uppercase(), chars.as_str()),
            }
        }
    }
}

fn is_valid_cc_switch_model_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= MAX_CC_SWITCH_MODEL_ID_LEN
        && trim_js(value) == value
        && !value.contains("://")
        && !has_unicode_control(value)
}

fn is_valid_cc_switch_effort(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 32
        && value != "default"
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

/// Structured protocol codec error carrying an HTTP-compatible status code (400, 422, 502).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProtocolCodecError {
    pub status: u16,
    pub message: String,
}

impl ProtocolCodecError {
    pub fn bad_request(message: impl Into<String>) -> Self {
        Self {
            status: 400,
            message: message.into(),
        }
    }

    pub fn unprocessable(message: impl Into<String>) -> Self {
        Self {
            status: 422,
            message: message.into(),
        }
    }

    pub fn bad_gateway(message: impl Into<String>) -> Self {
        Self {
            status: 502,
            message: message.into(),
        }
    }

    pub fn to_wire_error(&self) -> String {
        format!("[protocol_status:{}] {}", self.status, self.message)
    }
}

// ============================================================================
// Part A: Model ID Mapping & Alias / Prefix Normalization
// ============================================================================

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderModelIdInput {
    pub provider: String,
    pub model_id: String,
    #[serde(default)]
    pub resolved_model: Option<String>,
    #[serde(default)]
    pub effort: Option<String>,
    #[serde(default)]
    pub official_deepseek_anthropic: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NormalizedProviderModelId {
    pub provider: String,
    pub raw_id: String,
    pub canonical_id: String,
    pub bare_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub provider_prefix: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub family_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub inferred_effort: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rate_model: Option<String>,
    pub launch_model_id: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub default_efforts: Vec<String>,
}

fn canonicalize_provider_name(raw: &str) -> Result<String, ProtocolCodecError> {
    let trimmed = trim_js(raw).to_ascii_lowercase();
    match trimmed.as_str() {
        "antigravity" | "agy" => Ok("antigravity".to_string()),
        "claude" | "anthropic" => Ok("claude".to_string()),
        "codex" | "openai" => Ok("codex".to_string()),
        "deepseek" | "dsh" => Ok("deepseek".to_string()),
        "opencode" | "opencode-go" | "zcode" => Ok("opencode".to_string()),
        "gemini" | "google" => Ok("gemini".to_string()),
        "" => Err(ProtocolCodecError::bad_request("Provider name is required.")),
        other => {
            if other.len() > 64 || has_ascii_control(other) {
                Err(ProtocolCodecError::bad_request("Invalid provider name."))
            } else {
                Ok(other.to_string())
            }
        }
    }
}

fn strip_known_prefix<'a>(id: &'a str, prefixes: &[&str]) -> (Option<String>, &'a str) {
    for &prefix in prefixes {
        if id.len() > prefix.len() && id[..prefix.len()].eq_ignore_ascii_case(prefix) {
            return (
                Some(prefix.trim_end_matches('/').to_ascii_lowercase()),
                &id[prefix.len()..],
            );
        }
    }
    (None, id)
}

pub fn normalize_provider_model_id(
    input: &ProviderModelIdInput,
) -> Result<NormalizedProviderModelId, ProtocolCodecError> {
    let provider = canonicalize_provider_name(&input.provider)?;
    let raw_trimmed = trim_js(&input.model_id);
    if raw_trimmed.is_empty()
        || raw_trimmed.len() > MAX_PROTOCOL_NAME_LEN
        || has_ascii_control(raw_trimmed)
    {
        return Err(ProtocolCodecError::bad_request(
            "Invalid model ID: must be non-empty, <= 1024 bytes, and free of control characters.",
        ));
    }

    let requested_effort = input
        .effort
        .as_deref()
        .map(trim_js)
        .filter(|s| !s.is_empty());

    let resolved_override = input
        .resolved_model
        .as_deref()
        .map(trim_js)
        .filter(|s| !s.is_empty() && s.len() <= MAX_PROTOCOL_NAME_LEN && !has_ascii_control(s));

    match provider.as_str() {
        "antigravity" => {
            let (prefix, stripped) =
                strip_known_prefix(raw_trimmed, &["models/", "antigravity/", "google/", "gemini/"]);
            let resolved_base = if let Ok(numeric_id) = stripped.parse::<u64>() {
                antigravity_model_id_fallback(numeric_id)
                    .map(ToOwned::to_owned)
                    .unwrap_or_else(|| stripped.to_string())
            } else if stripped.contains(' ') || stripped.ends_with(')') {
                normalize_model_name(stripped)
            } else {
                stripped.to_string()
            };
            let canonical_id = resolved_override
                .map(ToOwned::to_owned)
                .unwrap_or(resolved_base);
            let (family_id, inferred_effort) = match split_antigravity_model_level(&canonical_id) {
                Some((fam, lvl)) => (Some(fam.to_string()), Some(lvl.to_string())),
                None => (None, None),
            };
            let launch_model_id = compose_antigravity_launch_model(&canonical_id, requested_effort);
            let rate = antigravity_rate_model(&canonical_id);
            let rate_model = if rate == canonical_id {
                None
            } else {
                Some(rate)
            };
            Ok(NormalizedProviderModelId {
                provider,
                raw_id: raw_trimmed.to_string(),
                bare_id: canonical_id.clone(),
                canonical_id,
                provider_prefix: prefix,
                family_id,
                inferred_effort,
                rate_model,
                launch_model_id,
                default_efforts: Vec::new(),
            })
        }
        "claude" => {
            let (prefix, stripped) = strip_known_prefix(raw_trimmed, &["anthropic/", "claude/"]);
            let base = if let Some(resolved) = resolved_override {
                resolved.to_string()
            } else if stripped.eq_ignore_ascii_case("default")
                || stripped.eq_ignore_ascii_case("opus")
                || stripped.eq_ignore_ascii_case("sonnet")
                || stripped.eq_ignore_ascii_case("haiku")
                || stripped.eq_ignore_ascii_case("fable")
            {
                stripped.to_ascii_lowercase()
            } else if (stripped.to_ascii_lowercase().starts_with("claude-")
                || stripped.to_ascii_lowercase().starts_with("claude "))
                && (stripped.contains('.') || stripped.contains(' '))
            {
                normalize_model_name(stripped)
            } else {
                stripped.to_string()
            };
            let family_id = infer_claude_family(&base).map(ToOwned::to_owned);
            Ok(NormalizedProviderModelId {
                provider,
                raw_id: raw_trimmed.to_string(),
                bare_id: base.clone(),
                launch_model_id: base.clone(),
                canonical_id: base,
                provider_prefix: prefix,
                family_id,
                inferred_effort: None,
                rate_model: None,
                default_efforts: Vec::new(),
            })
        }
        "codex" => {
            let (prefix, stripped) = strip_known_prefix(raw_trimmed, &["openai/", "codex/"]);
            let canonical_id = resolved_override.unwrap_or(stripped).to_string();
            Ok(NormalizedProviderModelId {
                provider,
                raw_id: raw_trimmed.to_string(),
                bare_id: canonical_id.clone(),
                launch_model_id: canonical_id.clone(),
                canonical_id,
                provider_prefix: prefix,
                family_id: None,
                inferred_effort: None,
                rate_model: None,
                default_efforts: Vec::new(),
            })
        }
        "deepseek" => {
            let (prefix, stripped) = strip_known_prefix(raw_trimmed, &["deepseek/", "dsh/"]);
            let canonical_id = resolved_override.unwrap_or(stripped).to_string();
            let lower = canonical_id.to_ascii_lowercase();
            let default_efforts = if input.official_deepseek_anthropic
                && DEEPSEEK_ANTHROPIC_MODELS.contains(&lower.as_str())
            {
                DEEPSEEK_ANTHROPIC_EFFORTS
                    .iter()
                    .map(|s| (*s).to_string())
                    .collect()
            } else {
                Vec::new()
            };
            Ok(NormalizedProviderModelId {
                provider,
                raw_id: raw_trimmed.to_string(),
                bare_id: canonical_id.clone(),
                launch_model_id: canonical_id.clone(),
                canonical_id,
                provider_prefix: prefix,
                family_id: None,
                inferred_effort: None,
                rate_model: None,
                default_efforts,
            })
        }
        "opencode" => {
            let (prefix, bare) = if let Some((vendor, rest)) = raw_trimmed.split_once('/') {
                let v = trim_js(vendor);
                let r = trim_js(rest);
                if !v.is_empty() && !r.is_empty() {
                    (Some(v.to_ascii_lowercase()), r)
                } else {
                    (None, raw_trimmed)
                }
            } else {
                (None, raw_trimmed)
            };
            let canonical_id = match &prefix {
                Some(p) => format!("{p}/{bare}"),
                None => bare.to_string(),
            };
            Ok(NormalizedProviderModelId {
                provider,
                raw_id: raw_trimmed.to_string(),
                bare_id: bare.to_string(),
                launch_model_id: canonical_id.clone(),
                canonical_id,
                provider_prefix: prefix,
                family_id: None,
                inferred_effort: None,
                rate_model: None,
                default_efforts: Vec::new(),
            })
        }
        "gemini" => {
            let (prefix, stripped) = strip_known_prefix(raw_trimmed, &["models/", "google/"]);
            let canonical_id = resolved_override.unwrap_or(stripped).to_string();
            Ok(NormalizedProviderModelId {
                provider,
                raw_id: raw_trimmed.to_string(),
                bare_id: canonical_id.clone(),
                launch_model_id: canonical_id.clone(),
                canonical_id,
                provider_prefix: prefix,
                family_id: None,
                inferred_effort: None,
                rate_model: None,
                default_efforts: Vec::new(),
            })
        }
        _ => {
            let canonical_id = resolved_override.unwrap_or(raw_trimmed).to_string();
            Ok(NormalizedProviderModelId {
                provider,
                raw_id: raw_trimmed.to_string(),
                bare_id: canonical_id.clone(),
                launch_model_id: canonical_id.clone(),
                canonical_id,
                provider_prefix: None,
                family_id: None,
                inferred_effort: None,
                rate_model: None,
                default_efforts: Vec::new(),
            })
        }
    }
}

fn infer_claude_family(model_id: &str) -> Option<&'static str> {
    let lower = model_id.to_ascii_lowercase();
    if lower == "opus" || lower.starts_with("claude-opus") {
        Some("opus")
    } else if lower == "sonnet" || lower.starts_with("claude-sonnet") {
        Some("sonnet")
    } else if lower == "haiku" || lower.starts_with("claude-haiku") {
        Some("haiku")
    } else if lower == "fable" || lower.starts_with("claude-fable") {
        Some("fable")
    } else {
        None
    }
}

// ============================================================================
// Part B: Request Parameter Normalization (Fast Mode, serviceTiers, effort)
// ============================================================================

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceTierChoiceInput {
    pub value: String,
    pub label: String,
    #[serde(default)]
    pub description: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderRequestParamsInput {
    pub provider: String,
    pub model_id: String,
    #[serde(default)]
    pub effort: Option<String>,
    #[serde(default)]
    pub supported_efforts: Option<Vec<String>>,
    #[serde(default)]
    pub service_tier: Option<String>,
    #[serde(default)]
    pub fast_mode: Option<bool>,
    #[serde(default)]
    pub model_service_tiers: Option<Vec<ServiceTierChoiceInput>>,
    #[serde(default)]
    pub listed_service_tiers: Option<Vec<String>>,
    #[serde(default)]
    pub reported_service_tier: Option<String>,
    #[serde(default)]
    pub supports_fast_mode: Option<bool>,
    #[serde(default)]
    pub max_tokens: Option<u64>,
    #[serde(default)]
    pub temperature: Option<f64>,
    #[serde(default)]
    pub top_p: Option<f64>,
    #[serde(default)]
    pub stop: Option<Vec<String>>,
    #[serde(default)]
    pub official_deepseek_anthropic: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NormalizedProviderRequestParams {
    pub provider: String,
    pub model_id: String,
    pub launch_model_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub effort: Option<String>,
    pub effort_valid: bool,
    pub effort_adjusted: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub service_tier: Option<String>,
    pub service_tier_adjusted: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fast_mode: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fast_service_tier: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub supports_fast_mode: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_tokens: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub temperature: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub top_p: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stop: Option<Vec<String>>,
}

pub fn is_fast_service_tier(value: &str, label: &str) -> bool {
    value.eq_ignore_ascii_case("fast") || label.eq_ignore_ascii_case("fast")
}

/// Mirrors `effectiveServiceTier` in `structured-agent-session-effective-tier.ts`.
pub fn effective_service_tier(
    tier: &str,
    model_tiers: Option<&[String]>,
    listed_tiers: &[String],
    reported: bool,
) -> String {
    if tier == STANDARD_SERVICE_TIER {
        return tier.to_string();
    }
    let Some(tiers) = model_tiers else {
        return tier.to_string();
    };
    if tiers.iter().any(|t| t == tier) {
        return tier.to_string();
    }
    if reported && !listed_tiers.iter().any(|t| t == tier) {
        tier.to_string()
    } else {
        STANDARD_SERVICE_TIER.to_string()
    }
}

/// Mirrors `effectiveAgentEffort` in `structured-agent-session-effective-effort.ts`.
pub fn effective_agent_effort(effort: &str, supported: &[String]) -> (String, bool) {
    if supported.is_empty() || supported.iter().any(|s| s == effort) {
        return (effort.to_string(), false);
    }
    let Some(target_rank) = effort_rank(effort) else {
        return (effort.to_string(), false);
    };
    let mut ranked: Vec<(usize, &str)> = supported
        .iter()
        .filter_map(|level| effort_rank(level).map(|r| (r, level.as_str())))
        .collect();
    ranked.sort_by_key(|(r, _)| *r);
    if let Some((_, higher_or_equal)) = ranked.iter().find(|(r, _)| *r >= target_rank) {
        return ((*higher_or_equal).to_string(), true);
    }
    if let Some((_, highest)) = ranked.last() {
        return ((*highest).to_string(), true);
    }
    (effort.to_string(), false)
}

pub fn normalize_provider_request_params(
    input: &ProviderRequestParamsInput,
) -> Result<NormalizedProviderRequestParams, ProtocolCodecError> {
    let normalized_model = normalize_provider_model_id(&ProviderModelIdInput {
        provider: input.provider.clone(),
        model_id: input.model_id.clone(),
        resolved_model: None,
        effort: input.effort.clone(),
        official_deepseek_anthropic: input.official_deepseek_anthropic,
    })?;

    // Validate sampling & token bounds
    if let Some(max_tokens) = input.max_tokens
        && max_tokens == 0
    {
        return Err(ProtocolCodecError::bad_request(
            "The output token limit must be positive.",
        ));
    }
    if let Some(temp) = input.temperature
        && (!temp.is_finite() || !(0.0..=2.0).contains(&temp))
    {
        return Err(ProtocolCodecError::bad_request(
            "Sampling parameters are outside their supported range.",
        ));
    }
    if let Some(top_p) = input.top_p
        && (!top_p.is_finite() || !(0.0..=1.0).contains(&top_p))
    {
        return Err(ProtocolCodecError::bad_request(
            "Sampling parameters are outside their supported range.",
        ));
    }
    let stop = match &input.stop {
        Some(items) => {
            if items.len() > MAX_PROTOCOL_STOP_SEQUENCES {
                return Err(ProtocolCodecError::bad_request(
                    "Stop sequences exceed maximum bounded capacity.",
                ));
            }
            Some(items.clone())
        }
        None => None,
    };

    // Validate & normalize effort / thinking level
    let supported_efforts: Vec<String> = match &input.supported_efforts {
        Some(levels) => {
            if levels.len() > MAX_PROTOCOL_EFFORTS {
                return Err(ProtocolCodecError::bad_request(
                    "Supported effort levels exceed maximum bounded capacity.",
                ));
            }
            levels
                .iter()
                .map(|s| trim_js(s).to_ascii_lowercase())
                .filter(|s| !s.is_empty())
                .collect()
        }
        None => normalized_model.default_efforts.clone(),
    };

    let raw_effort = input
        .effort
        .as_deref()
        .map(trim_js)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_ascii_lowercase())
        .or_else(|| normalized_model.inferred_effort.clone());

    let (effort, effort_valid, effort_adjusted) = match raw_effort {
        None => (None, true, false),
        Some(eff) => {
            if !is_valid_cc_switch_effort(&eff) && eff != "default" {
                return Err(ProtocolCodecError::bad_request(format!(
                    "Invalid reasoning effort value: {eff}"
                )));
            }
            if supported_efforts.is_empty() {
                let known = effort_rank(&eff).is_some()
                    || eff == "ultracode"
                    || eff == "ultra"
                    || eff == "auto";
                (Some(eff), known, false)
            } else if supported_efforts.iter().any(|s| s == &eff) {
                (Some(eff), true, false)
            } else {
                let (reconciled, adjusted) = effective_agent_effort(&eff, &supported_efforts);
                let valid = supported_efforts.iter().any(|s| s == &reconciled);
                (Some(reconciled), valid, adjusted)
            }
        }
    };

    // Recompute Antigravity launch model with reconciled effort
    let launch_model_id = if normalized_model.provider == "antigravity" {
        compose_antigravity_launch_model(&normalized_model.canonical_id, effort.as_deref())
    } else {
        normalized_model.launch_model_id
    };

    // Validate & normalize serviceTier and fastMode
    let model_tiers_input = input.model_service_tiers.as_deref();
    if let Some(tiers) = model_tiers_input
        && tiers.len() > MAX_PROTOCOL_SERVICE_TIERS
    {
        return Err(ProtocolCodecError::bad_request(
            "Model service tiers exceed maximum bounded capacity.",
        ));
    }

    let fast_service_tier = model_tiers_input.and_then(|tiers| {
        tiers
            .iter()
            .find(|t| is_fast_service_tier(&t.value, &t.label))
            .map(|t| t.value.clone())
    });

    let supports_fast_mode = match input.supports_fast_mode {
        Some(v) => Some(v),
        None => model_tiers_input.map(|_| fast_service_tier.is_some()),
    };

    let model_tier_values: Option<Vec<String>> =
        model_tiers_input.map(|tiers| tiers.iter().map(|t| t.value.clone()).collect());
    let listed_tiers: Vec<String> = input.listed_service_tiers.clone().unwrap_or_default();

    let requested_tier = input
        .service_tier
        .as_deref()
        .map(trim_js)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned)
        .or_else(|| {
            input.fast_mode.map(|fast| {
                if fast {
                    fast_service_tier
                        .clone()
                        .unwrap_or_else(|| "fast".to_string())
                } else {
                    STANDARD_SERVICE_TIER.to_string()
                }
            })
        });

    let (effective_tier, service_tier_adjusted) = match requested_tier {
        None => (None, false),
        Some(tier) => {
            if tier.len() > 64 || has_ascii_control(&tier) {
                return Err(ProtocolCodecError::bad_request("Invalid service tier."));
            }
            let reported = input
                .reported_service_tier
                .as_deref()
                .is_some_and(|r| r == tier);
            let resolved =
                effective_service_tier(&tier, model_tier_values.as_deref(), &listed_tiers, reported);
            let adjusted = resolved != tier;
            (Some(resolved), adjusted)
        }
    };

    let effective_fast_mode = match effective_tier.as_deref() {
        Some(STANDARD_SERVICE_TIER) => Some(false),
        Some(tier) => {
            if let Some(ref fast_tier) = fast_service_tier {
                if tier == fast_tier {
                    Some(true)
                } else {
                    None
                }
            } else if tier.eq_ignore_ascii_case("fast") {
                Some(true)
            } else {
                input.fast_mode
            }
        }
        None => input.fast_mode,
    };

    Ok(NormalizedProviderRequestParams {
        provider: normalized_model.provider,
        model_id: normalized_model.canonical_id,
        launch_model_id,
        effort,
        effort_valid,
        effort_adjusted,
        service_tier: effective_tier,
        service_tier_adjusted,
        fast_mode: effective_fast_mode,
        fast_service_tier,
        supports_fast_mode,
        max_tokens: input.max_tokens,
        temperature: input.temperature,
        top_p: input.top_p,
        stop,
    })
}

// ============================================================================
// Part C: Structured Response Frame Encoding & Decoding
// ============================================================================

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelUsageDelta {
    pub input: u64,
    pub output: u64,
    pub cached: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cache_creation: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "protocol", rename_all = "camelCase")]
pub enum ModelReasoningReplay {
    Anthropic { thinking: String, signature: String },
    Responses { item: Value },
    Summary { text: String },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ModelDelta {
    Text {
        text: String,
    },
    Reasoning {
        text: String,
    },
    Replay {
        replay: ModelReasoningReplay,
    },
    Tool {
        index: usize,
        #[serde(skip_serializing_if = "Option::is_none")]
        id: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        name: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        namespace: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        arguments: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        custom: Option<bool>,
    },
    Usage {
        usage: ModelUsageDelta,
    },
    Finish {
        reason: String,
    },
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DecodeResponseFrameInput {
    pub protocol: String,
    #[serde(default)]
    pub payload: Option<Value>,
    #[serde(default)]
    pub payload_json: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DecodedResponseFrame {
    pub protocol: String,
    pub deltas: Vec<ModelDelta>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EncodeResponseFrameInput {
    pub protocol: String,
    pub model: String,
    #[serde(default)]
    pub response_id: Option<String>,
    pub deltas: Vec<ModelDelta>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EncodedResponseFrame {
    pub protocol: String,
    pub payload: Value,
}

fn canonicalize_wire_protocol(raw: &str) -> Result<&'static str, ProtocolCodecError> {
    match trim_js(raw).to_ascii_lowercase().as_str() {
        "chat-completions" | "chat_completions" | "openai" | "deepseek" | "opencode" => {
            Ok("chat-completions")
        }
        "responses" | "codex" => Ok("responses"),
        "anthropic" | "claude" => Ok("anthropic"),
        "gemini" | "antigravity" | "google" => Ok("gemini"),
        other => Err(ProtocolCodecError::bad_request(format!(
            "Unsupported wire protocol: {other}"
        ))),
    }
}

fn protocol_object(value: &Value) -> Result<&Map<String, Value>, ProtocolCodecError> {
    value
        .as_object()
        .ok_or_else(|| ProtocolCodecError::bad_request("Expected a model protocol object."))
}

fn protocol_array(value: &Value) -> Result<&Vec<Value>, ProtocolCodecError> {
    value
        .as_array()
        .ok_or_else(|| ProtocolCodecError::bad_request("Expected a model protocol array."))
}

fn protocol_text(value: &Value) -> Result<&str, ProtocolCodecError> {
    value
        .as_str()
        .ok_or_else(|| ProtocolCodecError::bad_request("Expected model protocol text."))
}

fn protocol_index(value: &Value) -> Result<u64, ProtocolCodecError> {
    if let Some(n) = value.as_u64() {
        return Ok(n);
    }
    if let Some(f) = value.as_f64()
        && f.is_finite()
        && f >= 0.0
        && f.fract() == 0.0
        && f <= 9_007_199_254_740_991.0
    {
        return Ok(f as u64);
    }
    Err(ProtocolCodecError::bad_request(
        "Expected a nonnegative integer in the model protocol.",
    ))
}

fn protocol_name(value: &Value) -> Result<String, ProtocolCodecError> {
    let text = protocol_text(value)?;
    if trim_js(text).is_empty() || text.len() > MAX_PROTOCOL_NAME_LEN || has_ascii_control(text) {
        return Err(ProtocolCodecError::bad_request(
            "Invalid model protocol identity.",
        ));
    }
    Ok(text.to_string())
}

fn validate_json_object_string(raw: &str) -> Result<(), ProtocolCodecError> {
    let parsed: Value = serde_json::from_str(raw).map_err(|_| {
        ProtocolCodecError::bad_request("Tool arguments must be a complete JSON object.")
    })?;
    if !parsed.is_object() {
        return Err(ProtocolCodecError::bad_request(
            "Expected a model protocol object.",
        ));
    }
    Ok(())
}

fn assert_model_response(row: &Map<String, Value>) -> Result<(), ProtocolCodecError> {
    let is_error = row
        .get("error")
        .is_some_and(|v| !v.is_null() && v != &Value::Bool(false))
        || row.get("type").and_then(Value::as_str) == Some("error")
        || row.get("type").and_then(Value::as_str) == Some("response.failed")
        || row.get("status").and_then(Value::as_str) == Some("failed")
        || row.get("status").and_then(Value::as_str) == Some("cancelled");
    if is_error {
        let error_val = row.get("error").filter(|v| !v.is_null()).or_else(|| {
            row.get("response")
                .and_then(Value::as_object)
                .and_then(|r| r.get("error"))
                .filter(|v| !v.is_null())
        });
        if let Some(err) = error_val {
            let err_obj = protocol_object(err)?;
            let msg = err_obj
                .get("message")
                .map(protocol_text)
                .transpose()?
                .unwrap_or("The model stream failed.");
            return Err(ProtocolCodecError::bad_gateway(msg));
        }
        return Err(ProtocolCodecError::bad_gateway("The model stream failed."));
    }
    Ok(())
}

fn model_finish(value: Option<&Value>) -> Result<ModelDelta, ProtocolCodecError> {
    let s = match value {
        Some(Value::String(s)) => s.as_str(),
        Some(Value::Null) | None => "null",
        Some(other) => {
            return Err(ProtocolCodecError::bad_gateway(format!(
                "Unsupported completion status {other}."
            )));
        }
    };
    let reason = match s {
        "tool_calls" | "tool_use" => "tool_calls",
        "length" | "max_tokens" | "max_output_tokens" => "length",
        "content_filter" => "content_filter",
        "stop" | "end_turn" | "stop_sequence" | "completed" => "stop",
        other => {
            return Err(ProtocolCodecError::bad_gateway(format!(
                "Unsupported completion status {other}."
            )));
        }
    };
    Ok(ModelDelta::Finish {
        reason: reason.to_string(),
    })
}

fn response_finish(
    row: &Map<String, Value>,
    has_tools: bool,
) -> Result<ModelDelta, ProtocolCodecError> {
    match row.get("status").and_then(Value::as_str) {
        Some("incomplete") => {
            let details = row
                .get("incomplete_details")
                .ok_or_else(|| ProtocolCodecError::bad_request("Expected a model protocol object."))
                .and_then(protocol_object)?;
            model_finish(details.get("reason"))
        }
        Some("completed") => Ok(ModelDelta::Finish {
            reason: if has_tools {
                "tool_calls".to_string()
            } else {
                "stop".to_string()
            },
        }),
        _ => model_finish(row.get("status")),
    }
}

fn read_model_usage(
    row: &Map<String, Value>,
    protocol: &str,
) -> Result<ModelUsageDelta, ProtocolCodecError> {
    let opt_count = |val: Option<&Value>| -> Result<u64, ProtocolCodecError> {
        match val {
            None | Some(Value::Null) => Ok(0),
            Some(v) => protocol_index(v),
        }
    };

    let cached = if protocol == "anthropic" {
        opt_count(row.get("cache_read_input_tokens"))?
    } else if let Some(details) = row
        .get("prompt_tokens_details")
        .or_else(|| row.get("input_tokens_details"))
        .filter(|v| !v.is_null())
    {
        let details_obj = protocol_object(details)?;
        opt_count(details_obj.get("cached_tokens"))?
    } else {
        0
    };

    let creation = if protocol == "anthropic" {
        opt_count(row.get("cache_creation_input_tokens"))?
    } else {
        0
    };

    let base_input = opt_count(row.get("input_tokens").or_else(|| row.get("prompt_tokens")))?;
    let input = if protocol == "anthropic" {
        base_input
            .saturating_add(cached)
            .saturating_add(creation)
    } else {
        base_input
    };
    if cached > input {
        return Err(ProtocolCodecError::bad_gateway(
            "Cached usage exceeds input usage.",
        ));
    }
    let output = opt_count(
        row.get("output_tokens")
            .or_else(|| row.get("completion_tokens")),
    )?;
    Ok(ModelUsageDelta {
        input,
        output,
        cached,
        cache_creation: if creation > 0 { Some(creation) } else { None },
    })
}

fn decode_responses_item(
    item: &Map<String, Value>,
    index: usize,
) -> Result<Vec<ModelDelta>, ProtocolCodecError> {
    let item_type = item.get("type").and_then(Value::as_str).unwrap_or("");
    if item_type == "function_call" || item_type == "custom_tool_call" {
        let custom = item_type == "custom_tool_call";
        let args_val = if custom {
            item.get("input")
        } else {
            item.get("arguments")
        }
        .ok_or_else(|| ProtocolCodecError::bad_request("Expected model protocol text."))?;
        let args = protocol_text(args_val)?;
        if !custom {
            validate_json_object_string(args)?;
        }
        let id = item
            .get("call_id")
            .ok_or_else(|| ProtocolCodecError::bad_request("Expected model protocol text."))
            .and_then(protocol_name)?;
        let name = item
            .get("name")
            .ok_or_else(|| ProtocolCodecError::bad_request("Expected model protocol text."))
            .and_then(protocol_name)?;
        let namespace = match item.get("namespace") {
            Some(v) if !v.is_null() && v.as_str() != Some("") => Some(protocol_name(v)?),
            _ => None,
        };
        return Ok(vec![ModelDelta::Tool {
            index,
            id: Some(id),
            name: Some(name),
            namespace,
            arguments: Some(args.to_string()),
            custom: if custom { Some(true) } else { None },
        }]);
    }
    if item_type == "reasoning" {
        let mut out = Vec::new();
        if let Some(summary_val) = item.get("summary").filter(|v| !v.is_null()) {
            for raw in protocol_array(summary_val)? {
                let part = protocol_object(raw)?;
                if part.get("type").and_then(Value::as_str) != Some("summary_text") {
                    return Err(ProtocolCodecError::bad_gateway(
                        "Unsupported reasoning summary.",
                    ));
                }
                let text = part
                    .get("text")
                    .ok_or_else(|| ProtocolCodecError::bad_request("Expected model protocol text."))
                    .and_then(protocol_text)?;
                out.push(ModelDelta::Reasoning {
                    text: text.to_string(),
                });
            }
        }
        if let Some(enc) = item.get("encrypted_content").filter(|v| !v.is_null()) {
            let enc_text = protocol_text(enc)?;
            if !enc_text.is_empty() {
                out.push(ModelDelta::Replay {
                    replay: ModelReasoningReplay::Responses {
                        item: Value::Object(item.clone()),
                    },
                });
            }
        }
        return Ok(out);
    }
    if item_type != "message" || item.get("role").and_then(Value::as_str) != Some("assistant") {
        return Err(ProtocolCodecError::bad_gateway(format!(
            "Cannot translate response item {item_type}."
        )));
    }
    let content = item
        .get("content")
        .ok_or_else(|| ProtocolCodecError::bad_request("Expected a model protocol array."))
        .and_then(protocol_array)?;
    let mut out = Vec::new();
    for raw in content {
        let part = protocol_object(raw)?;
        let part_type = part.get("type").and_then(Value::as_str).unwrap_or("");
        if part_type == "refusal" {
            return Err(ProtocolCodecError::unprocessable(
                "The model provider refused this response.",
            ));
        }
        let has_annotations = part
            .get("annotations")
            .and_then(Value::as_array)
            .is_some_and(|a| !a.is_empty());
        if part_type != "output_text" || has_annotations {
            return Err(ProtocolCodecError::bad_gateway(format!(
                "Cannot translate response content {part_type}."
            )));
        }
        let text = part
            .get("text")
            .ok_or_else(|| ProtocolCodecError::bad_request("Expected model protocol text."))
            .and_then(protocol_text)?;
        out.push(ModelDelta::Text {
            text: text.to_string(),
        });
    }
    Ok(out)
}

fn decode_gemini_response(row: &Map<String, Value>) -> Result<Vec<ModelDelta>, ProtocolCodecError> {
    let mut deltas = Vec::new();
    let mut next_tool_index = 0usize;
    let mut saw_tool_call = false;
    let mut finish_reason: Option<String> = None;

    if let Some(candidates_val) = row.get("candidates").filter(|v| !v.is_null()) {
        let candidates = protocol_array(candidates_val)?;
        if let Some(first) = candidates.first() {
            let candidate = protocol_object(first)?;
            if let Some(content_val) = candidate.get("content").filter(|v| !v.is_null()) {
                let content = protocol_object(content_val)?;
                if let Some(parts_val) = content.get("parts").filter(|v| !v.is_null()) {
                    for raw_part in protocol_array(parts_val)? {
                        let part = protocol_object(raw_part)?;
                        if let Some(text_val) = part.get("text").filter(|v| !v.is_null()) {
                            let text = protocol_text(text_val)?;
                            if !text.is_empty() {
                                if part.get("thought").and_then(Value::as_bool) == Some(true) {
                                    deltas.push(ModelDelta::Reasoning {
                                        text: text.to_string(),
                                    });
                                } else {
                                    deltas.push(ModelDelta::Text {
                                        text: text.to_string(),
                                    });
                                }
                            }
                        }
                        if let Some(call_val) = part.get("functionCall").filter(|v| !v.is_null()) {
                            let call = protocol_object(call_val)?;
                            let index = next_tool_index;
                            next_tool_index += 1;
                            let id = match call.get("id").and_then(Value::as_str) {
                                Some(s) if !trim_js(s).is_empty() => {
                                    protocol_name(&Value::String(s.to_string()))?
                                }
                                _ => format!("gemini_call_{index}"),
                            };
                            let name = call
                                .get("name")
                                .ok_or_else(|| {
                                    ProtocolCodecError::bad_request("Expected model protocol text.")
                                })
                                .and_then(protocol_name)?;
                            let args_obj = match call.get("args") {
                                None | Some(Value::Null) => Value::Object(Map::new()),
                                Some(v) => {
                                    protocol_object(v)?;
                                    v.clone()
                                }
                            };
                            saw_tool_call = true;
                            deltas.push(ModelDelta::Tool {
                                index,
                                id: Some(id),
                                name: Some(name),
                                namespace: None,
                                arguments: Some(args_obj.to_string()),
                                custom: None,
                            });
                        }
                        if deltas.len() >= MAX_PROTOCOL_DELTAS {
                            return Err(ProtocolCodecError::bad_gateway(
                                "Decoded response deltas exceeded bounded capacity.",
                            ));
                        }
                    }
                }
            }
            if let Some(reason) = candidate
                .get("finishReason")
                .and_then(Value::as_str)
                .filter(|r| *r != "FINISH_REASON_UNSPECIFIED")
            {
                finish_reason = Some(reason.to_string());
            }
        }
    }

    if let Some(usage_val) = row.get("usageMetadata").filter(|v| !v.is_null()) {
        let usage_obj = protocol_object(usage_val)?;
        let opt_count = |v: Option<&Value>| -> Result<u64, ProtocolCodecError> {
            match v {
                None | Some(Value::Null) => Ok(0),
                Some(val) => protocol_index(val),
            }
        };
        let input = opt_count(usage_obj.get("promptTokenCount"))?;
        let output = opt_count(usage_obj.get("candidatesTokenCount"))?
            .saturating_add(opt_count(usage_obj.get("thoughtsTokenCount"))?);
        let cached = opt_count(usage_obj.get("cachedContentTokenCount"))?;
        if cached > input {
            return Err(ProtocolCodecError::bad_gateway(
                "Cached usage exceeds input usage.",
            ));
        }
        deltas.push(ModelDelta::Usage {
            usage: ModelUsageDelta {
                input,
                output,
                cached,
                cache_creation: None,
            },
        });
    }

    let stop_reason = match finish_reason.as_deref() {
        None | Some("STOP") => {
            if saw_tool_call {
                "tool_calls"
            } else {
                "stop"
            }
        }
        Some("MAX_TOKENS") => "length",
        Some(r) if GEMINI_CONTENT_FILTER_REASONS.contains(&r) => "content_filter",
        Some("MALFORMED_FUNCTION_CALL") => {
            return Err(ProtocolCodecError::bad_gateway(
                "The Gemini model returned a malformed function call.",
            ));
        }
        Some(other) => {
            return Err(ProtocolCodecError::bad_gateway(format!(
                "Unsupported Gemini completion status {other}."
            )));
        }
    };
    deltas.push(ModelDelta::Finish {
        reason: stop_reason.to_string(),
    });
    Ok(deltas)
}

pub fn decode_provider_response_frame(
    input: &DecodeResponseFrameInput,
) -> Result<DecodedResponseFrame, ProtocolCodecError> {
    let protocol = canonicalize_wire_protocol(&input.protocol)?;
    let parsed_storage: Value;
    let raw_val: &Value = match (&input.payload, &input.payload_json) {
        (Some(val), _) => val,
        (None, Some(json_str)) => {
            if json_str.len() > MAX_PROTOCOL_PAYLOAD_BYTES {
                return Err(ProtocolCodecError::bad_gateway(
                    "The model response exceeded the size limit.",
                ));
            }
            parsed_storage = serde_json::from_str(json_str)
                .map_err(|_| ProtocolCodecError::bad_request("Invalid JSON response payload."))?;
            &parsed_storage
        }
        (None, None) => {
            return Err(ProtocolCodecError::bad_request(
                "Either payload or payloadJson is required.",
            ));
        }
    };

    let row = protocol_object(raw_val)?;
    assert_model_response(row)?;

    if protocol == "gemini" {
        let deltas = decode_gemini_response(row)?;
        return Ok(DecodedResponseFrame {
            protocol: protocol.to_string(),
            deltas,
        });
    }

    let mut deltas = Vec::new();

    let stop: ModelDelta = if protocol == "chat-completions" {
        let choices = row
            .get("choices")
            .ok_or_else(|| ProtocolCodecError::bad_request("Expected a model protocol array."))
            .and_then(protocol_array)?;
        if choices.len() != 1 {
            return Err(ProtocolCodecError::bad_gateway(
                "Expected exactly one model response choice.",
            ));
        }
        let choice = protocol_object(&choices[0])?;
        let message = choice
            .get("message")
            .ok_or_else(|| ProtocolCodecError::bad_request("Expected a model protocol object."))
            .and_then(protocol_object)?;
        if message
            .get("refusal")
            .is_some_and(|v| !v.is_null() && v != &Value::Bool(false) && v.as_str() != Some(""))
        {
            return Err(ProtocolCodecError::unprocessable(
                "The model provider refused this response.",
            ));
        }
        if let Some(content) = message.get("content").filter(|v| !v.is_null()) {
            deltas.push(ModelDelta::Text {
                text: protocol_text(content)?.to_string(),
            });
        }
        if let Some(reasoning) = message.get("reasoning_content").filter(|v| !v.is_null()) {
            deltas.push(ModelDelta::Reasoning {
                text: protocol_text(reasoning)?.to_string(),
            });
        }
        if message
            .get("audio")
            .is_some_and(|v| !v.is_null() && v != &Value::Bool(false))
            || message
                .get("function_call")
                .is_some_and(|v| !v.is_null() && v != &Value::Bool(false))
        {
            return Err(ProtocolCodecError::bad_gateway(
                "Unsupported model response content.",
            ));
        }
        if let Some(tool_calls_val) = message.get("tool_calls").filter(|v| !v.is_null()) {
            for (index, raw_tool) in protocol_array(tool_calls_val)?.iter().enumerate() {
                if deltas.len() >= MAX_PROTOCOL_DELTAS {
                    return Err(ProtocolCodecError::bad_gateway(
                        "Decoded response deltas exceeded bounded capacity.",
                    ));
                }
                let call = protocol_object(raw_tool)?;
                if call.get("type").and_then(Value::as_str) != Some("function") {
                    return Err(ProtocolCodecError::bad_gateway(
                        "Unsupported tool response type.",
                    ));
                }
                let func = call
                    .get("function")
                    .ok_or_else(|| {
                        ProtocolCodecError::bad_request("Expected a model protocol object.")
                    })
                    .and_then(protocol_object)?;
                let args = func
                    .get("arguments")
                    .ok_or_else(|| ProtocolCodecError::bad_request("Expected model protocol text."))
                    .and_then(protocol_text)?;
                validate_json_object_string(args)?;
                let id = call
                    .get("id")
                    .ok_or_else(|| ProtocolCodecError::bad_request("Expected model protocol text."))
                    .and_then(protocol_name)?;
                let name = func
                    .get("name")
                    .ok_or_else(|| ProtocolCodecError::bad_request("Expected model protocol text."))
                    .and_then(protocol_name)?;
                deltas.push(ModelDelta::Tool {
                    index,
                    id: Some(id),
                    name: Some(name),
                    namespace: None,
                    arguments: Some(args.to_string()),
                    custom: None,
                });
            }
        }
        model_finish(choice.get("finish_reason"))?
    } else if protocol == "responses" {
        let output = row
            .get("output")
            .ok_or_else(|| ProtocolCodecError::bad_request("Expected a model protocol array."))
            .and_then(protocol_array)?;
        for (index, item_val) in output.iter().enumerate() {
            let item = protocol_object(item_val)?;
            let item_deltas = decode_responses_item(item, index)?;
            if deltas.len() + item_deltas.len() > MAX_PROTOCOL_DELTAS {
                return Err(ProtocolCodecError::bad_gateway(
                    "Decoded response deltas exceeded bounded capacity.",
                ));
            }
            deltas.extend(item_deltas);
        }
        let has_tools = deltas.iter().any(|d| matches!(d, ModelDelta::Tool { .. }));
        response_finish(row, has_tools)?
    } else {
        // anthropic
        let content = row
            .get("content")
            .ok_or_else(|| ProtocolCodecError::bad_request("Expected a model protocol array."))
            .and_then(protocol_array)?;
        for (index, val) in content.iter().enumerate() {
            if deltas.len() >= MAX_PROTOCOL_DELTAS {
                return Err(ProtocolCodecError::bad_gateway(
                    "Decoded response deltas exceeded bounded capacity.",
                ));
            }
            let item = protocol_object(val)?;
            let item_type = item.get("type").and_then(Value::as_str).unwrap_or("");
            if item_type == "text" || item_type == "thinking" {
                let text_val = item
                    .get("text")
                    .or_else(|| item.get("thinking"))
                    .ok_or_else(|| {
                        ProtocolCodecError::bad_request("Expected model protocol text.")
                    })?;
                let text = protocol_text(text_val)?;
                if item_type == "text" {
                    deltas.push(ModelDelta::Text {
                        text: text.to_string(),
                    });
                } else {
                    deltas.push(ModelDelta::Reasoning {
                        text: text.to_string(),
                    });
                    if let Some(sig_val) = item.get("signature").filter(|v| !v.is_null()) {
                        let sig = protocol_text(sig_val)?;
                        if !sig.is_empty() {
                            let thinking = item
                                .get("thinking")
                                .ok_or_else(|| {
                                    ProtocolCodecError::bad_request("Expected model protocol text.")
                                })
                                .and_then(protocol_text)?;
                            deltas.push(ModelDelta::Replay {
                                replay: ModelReasoningReplay::Anthropic {
                                    thinking: thinking.to_string(),
                                    signature: sig.to_string(),
                                },
                            });
                        }
                    }
                }
            } else if item_type == "tool_use" {
                let id = item
                    .get("id")
                    .ok_or_else(|| ProtocolCodecError::bad_request("Expected model protocol text."))
                    .and_then(protocol_name)?;
                let name = item
                    .get("name")
                    .ok_or_else(|| ProtocolCodecError::bad_request("Expected model protocol text."))
                    .and_then(protocol_name)?;
                let input_obj = item
                    .get("input")
                    .ok_or_else(|| {
                        ProtocolCodecError::bad_request("Expected a model protocol object.")
                    })
                    .and_then(protocol_object)?;
                deltas.push(ModelDelta::Tool {
                    index,
                    id: Some(id),
                    name: Some(name),
                    namespace: None,
                    arguments: Some(Value::Object(input_obj.clone()).to_string()),
                    custom: None,
                });
            } else {
                return Err(ProtocolCodecError::bad_gateway(format!(
                    "Cannot translate response content {item_type}."
                )));
            }
        }
        model_finish(row.get("stop_reason"))?
    };

    if let Some(usage_val) = row.get("usage").filter(|v| !v.is_null()) {
        let usage = read_model_usage(protocol_object(usage_val)?, protocol)?;
        deltas.push(ModelDelta::Usage { usage });
    }
    deltas.push(stop);

    Ok(DecodedResponseFrame {
        protocol: protocol.to_string(),
        deltas,
    })
}

pub fn encode_provider_response_frame(
    input: &EncodeResponseFrameInput,
) -> Result<EncodedResponseFrame, ProtocolCodecError> {
    let protocol = canonicalize_wire_protocol(&input.protocol)?;
    if input.deltas.len() > MAX_PROTOCOL_DELTAS {
        return Err(ProtocolCodecError::bad_request(
            "Response deltas exceed bounded capacity.",
        ));
    }
    let model = protocol_name(&Value::String(input.model.clone()))?;
    let response_id = input
        .response_id
        .as_deref()
        .map(trim_js)
        .filter(|s| !s.is_empty())
        .unwrap_or("resp_tavro");

    let mut text_parts: Vec<String> = Vec::new();
    let mut reasoning_parts: Vec<String> = Vec::new();
    let mut replays: Vec<&ModelReasoningReplay> = Vec::new();
    let mut tools: Vec<(&ModelDelta, usize)> = Vec::new();
    let mut usage: Option<&ModelUsageDelta> = None;
    let mut finish_reason = "stop";

    for (i, delta) in input.deltas.iter().enumerate() {
        match delta {
            ModelDelta::Text { text } => text_parts.push(text.clone()),
            ModelDelta::Reasoning { text } => reasoning_parts.push(text.clone()),
            ModelDelta::Replay { replay } => replays.push(replay),
            ModelDelta::Tool { .. } => tools.push((delta, i)),
            ModelDelta::Usage { usage: u } => usage = Some(u),
            ModelDelta::Finish { reason } => finish_reason = reason.as_str(),
        }
    }

    let payload = match protocol {
        "chat-completions" => {
            let mut message = Map::new();
            message.insert("role".to_string(), Value::String("assistant".to_string()));
            if !text_parts.is_empty() {
                message.insert("content".to_string(), Value::String(text_parts.concat()));
            }
            if !reasoning_parts.is_empty() {
                message.insert(
                    "reasoning_content".to_string(),
                    Value::String(reasoning_parts.concat()),
                );
            }
            if !tools.is_empty() {
                let mut tool_calls = Vec::with_capacity(tools.len());
                for (delta, _) in &tools {
                    if let ModelDelta::Tool {
                        id,
                        name,
                        arguments,
                        ..
                    } = delta
                    {
                        let args = arguments.as_deref().unwrap_or("{}");
                        validate_json_object_string(args)?;
                        tool_calls.push(json!({
                            "id": id.as_deref().unwrap_or("call_0"),
                            "type": "function",
                            "function": {
                                "name": name.as_deref().unwrap_or("tool"),
                                "arguments": args,
                            }
                        }));
                    }
                }
                message.insert("tool_calls".to_string(), Value::Array(tool_calls));
            }
            let mut root = json!({
                "id": response_id,
                "model": model,
                "choices": [{
                    "index": 0,
                    "message": Value::Object(message),
                    "finish_reason": finish_reason,
                }]
            });
            if let Some(u) = usage {
                let mut u_obj = json!({
                    "prompt_tokens": u.input,
                    "completion_tokens": u.output,
                });
                if u.cached > 0 {
                    u_obj["prompt_tokens_details"] = json!({ "cached_tokens": u.cached });
                }
                root["usage"] = u_obj;
            }
            root
        }
        "responses" => {
            let mut output_items: Vec<Value> = Vec::new();
            if !reasoning_parts.is_empty() {
                let summary: Vec<Value> = reasoning_parts
                    .iter()
                    .map(|t| json!({ "type": "summary_text", "text": t }))
                    .collect();
                let mut item = json!({
                    "type": "reasoning",
                    "summary": summary,
                });
                for replay in &replays {
                    if let ModelReasoningReplay::Responses { item: replay_item } = replay
                        && let Some(enc) = replay_item.get("encrypted_content")
                    {
                        item["encrypted_content"] = enc.clone();
                    }
                }
                output_items.push(item);
            }
            if !text_parts.is_empty() {
                let content: Vec<Value> = text_parts
                    .iter()
                    .map(|t| json!({ "type": "output_text", "text": t }))
                    .collect();
                output_items.push(json!({
                    "type": "message",
                    "role": "assistant",
                    "content": content,
                }));
            }
            for (delta, _) in &tools {
                if let ModelDelta::Tool {
                    id,
                    name,
                    namespace,
                    arguments,
                    custom,
                    ..
                } = delta
                {
                    let is_custom = *custom == Some(true);
                    let mut obj = Map::new();
                    obj.insert(
                        "type".to_string(),
                        Value::String(
                            if is_custom {
                                "custom_tool_call"
                            } else {
                                "function_call"
                            }
                            .to_string(),
                        ),
                    );
                    obj.insert(
                        "call_id".to_string(),
                        Value::String(id.as_deref().unwrap_or("call_0").to_string()),
                    );
                    obj.insert(
                        "name".to_string(),
                        Value::String(name.as_deref().unwrap_or("tool").to_string()),
                    );
                    if let Some(ns) = namespace {
                        obj.insert("namespace".to_string(), Value::String(ns.clone()));
                    }
                    if is_custom {
                        obj.insert(
                            "input".to_string(),
                            Value::String(arguments.as_deref().unwrap_or("").to_string()),
                        );
                    } else {
                        let args = arguments.as_deref().unwrap_or("{}");
                        validate_json_object_string(args)?;
                        obj.insert("arguments".to_string(), Value::String(args.to_string()));
                    }
                    output_items.push(Value::Object(obj));
                }
            }
            let (status, incomplete_details) = match finish_reason {
                "length" => ("incomplete", Some(json!({ "reason": "max_output_tokens" }))),
                "content_filter" => ("incomplete", Some(json!({ "reason": "content_filter" }))),
                _ => ("completed", None),
            };
            let mut root = json!({
                "id": response_id,
                "model": model,
                "status": status,
                "output": output_items,
            });
            if let Some(details) = incomplete_details {
                root["incomplete_details"] = details;
            }
            if let Some(u) = usage {
                let mut u_obj = json!({
                    "input_tokens": u.input,
                    "output_tokens": u.output,
                });
                if u.cached > 0 {
                    u_obj["input_tokens_details"] = json!({ "cached_tokens": u.cached });
                }
                root["usage"] = u_obj;
            }
            root
        }
        "anthropic" => {
            let mut content: Vec<Value> = Vec::new();
            let anthropic_sig = replays.iter().find_map(|r| match r {
                ModelReasoningReplay::Anthropic { signature, .. } => Some(signature.as_str()),
                _ => None,
            });
            if !reasoning_parts.is_empty() {
                let mut block = json!({
                    "type": "thinking",
                    "thinking": reasoning_parts.concat(),
                });
                if let Some(sig) = anthropic_sig {
                    block["signature"] = Value::String(sig.to_string());
                }
                content.push(block);
            }
            for text in &text_parts {
                content.push(json!({ "type": "text", "text": text }));
            }
            for (delta, _) in &tools {
                if let ModelDelta::Tool {
                    id,
                    name,
                    arguments,
                    ..
                } = delta
                {
                    let args_str = arguments.as_deref().unwrap_or("{}");
                    let parsed: Value = serde_json::from_str(args_str).map_err(|_| {
                        ProtocolCodecError::bad_request(
                            "Tool arguments must be a complete JSON object.",
                        )
                    })?;
                    protocol_object(&parsed)?;
                    content.push(json!({
                        "type": "tool_use",
                        "id": id.as_deref().unwrap_or("toolu_0"),
                        "name": name.as_deref().unwrap_or("tool"),
                        "input": parsed,
                    }));
                }
            }
            let stop_reason = match finish_reason {
                "tool_calls" => "tool_use",
                "length" => "max_tokens",
                "content_filter" => "content_filter",
                _ => "end_turn",
            };
            let mut root = json!({
                "id": response_id,
                "type": "message",
                "role": "assistant",
                "model": model,
                "content": content,
                "stop_reason": stop_reason,
            });
            if let Some(u) = usage {
                let creation = u.cache_creation.unwrap_or(0);
                let uncached_input = u.input.saturating_sub(u.cached).saturating_sub(creation);
                let mut u_obj = json!({
                    "input_tokens": uncached_input,
                    "output_tokens": u.output,
                });
                if u.cached > 0 {
                    u_obj["cache_read_input_tokens"] = json!(u.cached);
                }
                if creation > 0 {
                    u_obj["cache_creation_input_tokens"] = json!(creation);
                }
                root["usage"] = u_obj;
            }
            root
        }
        "gemini" => {
            let mut parts: Vec<Value> = Vec::new();
            for reasoning in &reasoning_parts {
                parts.push(json!({ "text": reasoning, "thought": true }));
            }
            for text in &text_parts {
                parts.push(json!({ "text": text }));
            }
            for (delta, _) in &tools {
                if let ModelDelta::Tool {
                    id,
                    name,
                    arguments,
                    ..
                } = delta
                {
                    let args_str = arguments.as_deref().unwrap_or("{}");
                    let parsed: Value = serde_json::from_str(args_str).map_err(|_| {
                        ProtocolCodecError::bad_request(
                            "Tool arguments must be a complete JSON object.",
                        )
                    })?;
                    protocol_object(&parsed)?;
                    let mut fc = json!({
                        "name": name.as_deref().unwrap_or("tool"),
                        "args": parsed,
                    });
                    if let Some(call_id) = id {
                        fc["id"] = Value::String(call_id.clone());
                    }
                    parts.push(json!({ "functionCall": fc }));
                }
            }
            let gemini_reason = match finish_reason {
                "length" => "MAX_TOKENS",
                "content_filter" => "SAFETY",
                _ => "STOP",
            };
            let mut root = json!({
                "candidates": [{
                    "content": {
                        "role": "model",
                        "parts": parts,
                    },
                    "finishReason": gemini_reason,
                }]
            });
            if let Some(u) = usage {
                let mut u_obj = json!({
                    "promptTokenCount": u.input,
                    "candidatesTokenCount": u.output,
                });
                if u.cached > 0 {
                    u_obj["cachedContentTokenCount"] = json!(u.cached);
                }
                root["usageMetadata"] = u_obj;
            }
            root
        }
        _ => unreachable!(),
    };

    Ok(EncodedResponseFrame {
        protocol: protocol.to_string(),
        payload,
    })
}

// ============================================================================
// Part D: Provider Model Catalog Page Parsers (Codex & CC-Switch)
// ============================================================================

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexModelPageInput {
    pub response: Value,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexModelPageOutput {
    pub models: Vec<ModelOption>,
    pub next_cursor: Option<String>,
    pub complete: bool,
}

fn non_empty_text(val: Option<&Value>) -> Option<String> {
    let s = val?.as_str()?;
    if trim_js(s).is_empty() {
        None
    } else {
        Some(s.to_string())
    }
}

fn make_option_choice(value: String, label: String, description: Option<String>) -> OptionChoice {
    let mut extra = BTreeMap::new();
    if let Some(desc) = description {
        extra.insert("description".to_string(), Value::String(desc));
    }
    OptionChoice {
        value,
        label,
        extra,
    }
}

fn read_codex_service_tiers(row: &Map<String, Value>) -> Option<Vec<OptionChoice>> {
    if let Some(modern) = row.get("serviceTiers").and_then(Value::as_array)
        && !modern.is_empty()
    {
        let mut out = Vec::new();
        for item in modern.iter().take(MAX_PROTOCOL_SERVICE_TIERS) {
            if let Some(obj) = item.as_object()
                && let (Some(id), Some(name)) =
                    (non_empty_text(obj.get("id")), non_empty_text(obj.get("name")))
            {
                let description = non_empty_text(obj.get("description"));
                out.push(make_option_choice(id, name, description));
            }
        }
        return Some(out);
    }
    if let Some(legacy) = row.get("additionalSpeedTiers").and_then(Value::as_array)
        && !legacy.is_empty()
    {
        let mut out = Vec::new();
        for item in legacy.iter().take(MAX_PROTOCOL_SERVICE_TIERS) {
            if let Some(id) = non_empty_text(Some(item)) {
                let label = if id.eq_ignore_ascii_case("fast") {
                    "Fast".to_string()
                } else {
                    id.clone()
                };
                out.push(make_option_choice(id, label, None));
            }
        }
        return Some(out);
    }
    if row.get("serviceTiers").is_some_and(Value::is_array)
        || row.get("additionalSpeedTiers").is_some_and(Value::is_array)
    {
        return Some(Vec::new());
    }
    None
}

pub fn parse_codex_model_catalog_page(
    input: &CodexModelPageInput,
) -> Result<CodexModelPageOutput, ProtocolCodecError> {
    let Some(response) = input.response.as_object() else {
        return Ok(CodexModelPageOutput {
            models: Vec::new(),
            next_cursor: None,
            complete: false,
        });
    };
    let mut complete = response.get("data").is_some_and(Value::is_array);
    let rows = response
        .get("data")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or(&[]);

    let mut models = Vec::new();
    let mut seen = HashSet::new();

    for raw in rows.iter().take(MAX_PROTOCOL_MODELS) {
        let Some(row) = raw.as_object() else {
            complete = false;
            continue;
        };
        if row.get("hidden").and_then(Value::as_bool) == Some(true) {
            continue;
        }
        let id = non_empty_text(row.get("model")).or_else(|| non_empty_text(row.get("id")));
        let label = non_empty_text(row.get("displayName")).or_else(|| id.clone());
        let (Some(id), Some(label)) = (id, label) else {
            complete = false;
            continue;
        };
        if !seen.insert(id.clone()) {
            continue;
        }
        let description = non_empty_text(row.get("description"));
        let default_effort = non_empty_text(row.get("defaultReasoningEffort"));
        let raw_efforts = row
            .get("supportedReasoningEfforts")
            .and_then(Value::as_array);
        let mut efforts = Vec::new();
        if let Some(arr) = raw_efforts {
            for item in arr.iter().take(MAX_PROTOCOL_EFFORTS) {
                if let Some(obj) = item.as_object()
                    && let Some(effort_val) = non_empty_text(obj.get("reasoningEffort"))
                {
                    let label = effort_display_label(&effort_val);
                    efforts.push(make_option_choice(
                        effort_val,
                        label,
                        non_empty_text(obj.get("description")),
                    ));
                }
            }
        }
        let efforts_known = match raw_efforts {
            Some(arr) if arr.len() == efforts.len() => None,
            _ => Some(false),
        };
        let service_tiers = read_codex_service_tiers(row);
        let supports_fast_mode = service_tiers.as_ref().map(|tiers| {
            tiers
                .iter()
                .any(|t| is_fast_service_tier(&t.value, &t.label))
        });

        let mut extra = BTreeMap::new();
        if let Some(desc) = description {
            extra.insert("description".to_string(), Value::String(desc));
        }
        if let Some(tiers) = service_tiers
            && let Ok(tiers_val) = serde_json::to_value(tiers)
        {
            extra.insert("serviceTiers".to_string(), tiers_val);
        }

        models.push(ModelOption {
            id,
            resolved_model: None,
            label,
            is_default: row.get("isDefault").and_then(Value::as_bool) == Some(true),
            default_effort: default_effort.clone(),
            declared_default_effort: Some(match default_effort {
                Some(ref eff) => Value::String(eff.clone()),
                None => Value::Null,
            }),
            efforts,
            chat_efforts: None,
            efforts_known,
            supports_fast_mode,
            default_fast_mode: None,
            extra,
        });
    }

    let next_cursor_raw = response.get("nextCursor");
    let next_cursor = non_empty_text(next_cursor_raw);
    if let Some(val) = next_cursor_raw
        && !val.is_null()
        && next_cursor.is_none()
    {
        complete = false;
    }

    Ok(CodexModelPageOutput {
        models,
        next_cursor,
        complete,
    })
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CcSwitchModelPageInput {
    pub protocol: String,
    pub payload: Value,
    #[serde(default)]
    pub official_deepseek_anthropic: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CcSwitchParsedModel {
    pub id: String,
    pub label: String,
    pub reasoning_levels: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reasoning_unavailable: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CcSwitchModelPageOutput {
    pub models: Vec<CcSwitchParsedModel>,
    pub has_more: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub next_cursor: Option<String>,
}

pub fn parse_cc_switch_model_catalog_page(
    input: &CcSwitchModelPageInput,
) -> Result<CcSwitchModelPageOutput, ProtocolCodecError> {
    let protocol = canonicalize_wire_protocol(&input.protocol)?;
    let row = protocol_object(&input.payload)?;

    if protocol == "gemini" {
        let items = row
            .get("models")
            .ok_or_else(|| {
                ProtocolCodecError::bad_request(
                    "This provider returned an invalid or oversized model catalog.",
                )
            })
            .and_then(protocol_array)?;
        if items.len() > MAX_PROTOCOL_MODELS {
            return Err(ProtocolCodecError::bad_request(
                "This provider returned an invalid or oversized model catalog.",
            ));
        }
        let next_cursor = match row.get("nextPageToken") {
            None | Some(Value::Null) => None,
            Some(v) => {
                let s = protocol_text(v)?;
                if s.len() > MAX_CC_SWITCH_DISPLAY_NAME_LEN {
                    return Err(ProtocolCodecError::bad_request(
                        "This provider returned an invalid or oversized model catalog.",
                    ));
                }
                if s.is_empty() {
                    None
                } else {
                    Some(s.to_string())
                }
            }
        };
        let mut models = Vec::new();
        for item_val in items {
            let entry = protocol_object(item_val)?;
            let name = entry
                .get("name")
                .ok_or_else(|| {
                    ProtocolCodecError::bad_request(
                        "This provider returned an invalid or oversized model catalog.",
                    )
                })
                .and_then(protocol_text)?;
            if name.is_empty() || name.len() > MAX_CC_SWITCH_DISPLAY_NAME_LEN {
                return Err(ProtocolCodecError::bad_request(
                    "This provider returned an invalid or oversized model catalog.",
                ));
            }
            let id = name.strip_prefix("models/").unwrap_or(name);
            if !is_valid_cc_switch_model_id(id) {
                continue;
            }
            let display_name = match entry.get("displayName") {
                None | Some(Value::Null) => None,
                Some(v) => {
                    let s = protocol_text(v)?;
                    if s.len() > MAX_CC_SWITCH_DISPLAY_NAME_LEN {
                        return Err(ProtocolCodecError::bad_request(
                            "This provider returned an invalid or oversized model catalog.",
                        ));
                    }
                    Some(s)
                }
            };
            let label = display_name
                .map(trim_js)
                .filter(|s| !s.is_empty())
                .unwrap_or(id);
            if has_unicode_control(label) {
                return Err(ProtocolCodecError::bad_request(
                    "This provider returned an invalid model label.",
                ));
            }
            models.push(CcSwitchParsedModel {
                id: id.to_string(),
                label: label.to_string(),
                reasoning_levels: Vec::new(),
                reasoning_unavailable: None,
            });
        }
        return Ok(CcSwitchModelPageOutput {
            has_more: next_cursor.is_some(),
            next_cursor,
            models,
        });
    }

    // Anthropic / OpenAI Chat-Completions / Responses model list page
    let items = row
        .get("data")
        .ok_or_else(|| {
            ProtocolCodecError::bad_request(
                "This provider returned an invalid or oversized model catalog.",
            )
        })
        .and_then(protocol_array)?;
    if items.len() > MAX_PROTOCOL_MODELS {
        return Err(ProtocolCodecError::bad_request(
            "This provider returned an invalid or oversized model catalog.",
        ));
    }
    let has_more = match row.get("has_more") {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(_) => {
            return Err(ProtocolCodecError::bad_request(
                "This provider returned an invalid or oversized model catalog.",
            ));
        }
    };
    let next_cursor = match row.get("last_id") {
        None | Some(Value::Null) => None,
        Some(v) => {
            let s = protocol_text(v)?;
            if !is_valid_cc_switch_model_id(s) {
                return Err(ProtocolCodecError::bad_request(
                    "This provider returned an invalid or oversized model catalog.",
                ));
            }
            Some(s.to_string())
        }
    };

    let mut models = Vec::with_capacity(items.len());
    for item_val in items {
        let entry = protocol_object(item_val)?;
        let id = entry
            .get("id")
            .ok_or_else(|| {
                ProtocolCodecError::bad_request(
                    "This provider returned an invalid or oversized model catalog.",
                )
            })
            .and_then(protocol_text)?;
        if !is_valid_cc_switch_model_id(id) {
            return Err(ProtocolCodecError::bad_request(
                "This provider returned an invalid or oversized model catalog.",
            ));
        }
        let display_name = match entry.get("display_name") {
            None | Some(Value::Null) => None,
            Some(v) => {
                let s = protocol_text(v)?;
                if s.len() > MAX_CC_SWITCH_DISPLAY_NAME_LEN {
                    return Err(ProtocolCodecError::bad_request(
                        "This provider returned an invalid or oversized model catalog.",
                    ));
                }
                Some(s)
            }
        };
        let label = match display_name {
            Some(s) if !s.is_empty() => s,
            _ => id,
        };
        if has_unicode_control(label) {
            return Err(ProtocolCodecError::bad_request(
                "This provider returned an invalid model label.",
            ));
        }

        let published_efforts: Option<Vec<String>> = match entry.get("effort") {
            None | Some(Value::Null) => None,
            Some(eff_val) => {
                let eff_obj = protocol_object(eff_val)?;
                match eff_obj.get("supported_levels") {
                    None | Some(Value::Null) => None,
                    Some(levels_val) => {
                        let levels_arr = protocol_array(levels_val)?;
                        if levels_arr.len() > MAX_PROTOCOL_EFFORTS {
                            return Err(ProtocolCodecError::bad_request(
                                "This provider returned an invalid or oversized model catalog.",
                            ));
                        }
                        let mut seen_levels = HashSet::new();
                        let mut out = Vec::with_capacity(levels_arr.len());
                        for lv in levels_arr {
                            let s = protocol_text(lv)?;
                            if !is_valid_cc_switch_effort(s) || !seen_levels.insert(s) {
                                return Err(ProtocolCodecError::bad_request(
                                    "This provider returned an invalid or oversized model catalog.",
                                ));
                            }
                            out.push(s.to_string());
                        }
                        Some(out)
                    }
                }
            }
        };

        let reasoning_unavailable = published_efforts
            .as_ref()
            .filter(|v| v.is_empty())
            .map(|_| true);

        let reasoning_levels = match published_efforts {
            Some(levels) => levels,
            None if input.official_deepseek_anthropic && DEEPSEEK_ANTHROPIC_MODELS.contains(&id) => {
                DEEPSEEK_ANTHROPIC_EFFORTS
                    .iter()
                    .map(|s| (*s).to_string())
                    .collect()
            }
            None => Vec::new(),
        };

        models.push(CcSwitchParsedModel {
            id: id.to_string(),
            label: label.to_string(),
            reasoning_levels,
            reasoning_unavailable,
        });
    }

    Ok(CcSwitchModelPageOutput {
        models,
        has_more,
        next_cursor,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::antigravity_models::{antigravity_model_choices, resolve_antigravity_model_alias};

    #[test]
    fn normalizes_model_ids_across_all_providers() {
        // Antigravity: numeric fallback, level split, conflict launch reconciliation
        let agy_num = normalize_provider_model_id(&ProviderModelIdInput {
            provider: "antigravity".to_string(),
            model_id: "1532".to_string(),
            resolved_model: None,
            effort: None,
            official_deepseek_anthropic: false,
        })
        .unwrap();
        assert_eq!(agy_num.canonical_id, "gemini-4-neon");
        assert_eq!(resolve_antigravity_model_alias("1532"), "gemini-4-neon");

        let agy_leveled = normalize_provider_model_id(&ProviderModelIdInput {
            provider: "antigravity".to_string(),
            model_id: "models/gemini-3.8-flash-high".to_string(),
            resolved_model: None,
            effort: Some("low".to_string()),
            official_deepseek_anthropic: false,
        })
        .unwrap();
        assert_eq!(agy_leveled.provider_prefix.as_deref(), Some("models"));
        assert_eq!(agy_leveled.canonical_id, "gemini-3.8-flash-high");
        assert_eq!(agy_leveled.family_id.as_deref(), Some("gemini-3.8-flash"));
        assert_eq!(agy_leveled.inferred_effort.as_deref(), Some("high"));
        assert_eq!(agy_leveled.launch_model_id, "gemini-3.8-flash");
        assert_eq!(agy_leveled.rate_model.as_deref(), Some("gemini-3.8-flash"));

        // Antigravity family choice collapse
        let choices = antigravity_model_choices(&[
            (
                "gemini-3.8-flash-low".to_string(),
                "Gemini 3.8 Flash (Low)".to_string(),
            ),
            (
                "gemini-3.8-flash-high".to_string(),
                "Gemini 3.8 Flash (High)".to_string(),
            ),
            ("claude-opus-4-6".to_string(), "Claude Opus 4.6".to_string()),
        ]);
        assert_eq!(
            choices,
            vec![
                (
                    "gemini-3.8-flash".to_string(),
                    "Gemini 3.8 Flash".to_string()
                ),
                ("claude-opus-4-6".to_string(), "Claude Opus 4.6".to_string()),
            ]
        );

        // Claude: anthropic/ prefix + dotted version normalization
        let claude = normalize_provider_model_id(&ProviderModelIdInput {
            provider: "claude".to_string(),
            model_id: "anthropic/Claude 4.6 Opus".to_string(),
            resolved_model: None,
            effort: None,
            official_deepseek_anthropic: false,
        })
        .unwrap();
        assert_eq!(claude.canonical_id, "claude-opus-4-6");
        assert_eq!(claude.family_id.as_deref(), Some("opus"));

        // Codex: openai/ prefix + BUG-006 U+0085 NEL preservation
        let codex = normalize_provider_model_id(&ProviderModelIdInput {
            provider: "codex".to_string(),
            model_id: "  openai/gpt-5.4\u{0085} ".to_string(),
            resolved_model: None,
            effort: None,
            official_deepseek_anthropic: false,
        })
        .unwrap();
        assert_eq!(codex.canonical_id, "gpt-5.4\u{0085}");

        // DeepSeek: official Anthropic endpoint infers default efforts
        let deepseek = normalize_provider_model_id(&ProviderModelIdInput {
            provider: "deepseek".to_string(),
            model_id: "deepseek/deepseek-v4-pro".to_string(),
            resolved_model: None,
            effort: None,
            official_deepseek_anthropic: true,
        })
        .unwrap();
        assert_eq!(deepseek.canonical_id, "deepseek-v4-pro");
        assert_eq!(deepseek.default_efforts, vec!["low", "high", "max"]);

        // OpenCode: preserves vendor/model qualified ID and splits bare ID
        let opencode = normalize_provider_model_id(&ProviderModelIdInput {
            provider: "opencode".to_string(),
            model_id: "Anthropic/claude-sonnet-4-5".to_string(),
            resolved_model: None,
            effort: None,
            official_deepseek_anthropic: false,
        })
        .unwrap();
        assert_eq!(opencode.provider_prefix.as_deref(), Some("anthropic"));
        assert_eq!(opencode.bare_id, "claude-sonnet-4-5");
        assert_eq!(opencode.canonical_id, "anthropic/claude-sonnet-4-5");
    }

    #[test]
    fn normalizes_request_params_matrix_fast_mode_tiers_and_effort() {
        // Codex: fastMode=true resolves to model's fastServiceTier ("priority"), unlisted tier falls back to "default"
        let codex_fast = normalize_provider_request_params(&ProviderRequestParamsInput {
            provider: "codex".to_string(),
            model_id: "gpt-5.4".to_string(),
            effort: Some("minimal".to_string()),
            supported_efforts: Some(vec!["low".to_string(), "high".to_string()]),
            service_tier: None,
            fast_mode: Some(true),
            model_service_tiers: Some(vec![ServiceTierChoiceInput {
                value: "priority".to_string(),
                label: "Fast".to_string(),
                description: None,
            }]),
            listed_service_tiers: Some(vec!["priority".to_string(), "flex".to_string()]),
            reported_service_tier: None,
            supports_fast_mode: None,
            max_tokens: Some(4096),
            temperature: Some(0.7),
            top_p: Some(0.95),
            stop: Some(vec!["END".to_string()]),
            official_deepseek_anthropic: false,
        })
        .unwrap();
        assert_eq!(codex_fast.effort.as_deref(), Some("low"));
        assert!(codex_fast.effort_adjusted);
        assert!(codex_fast.effort_valid);
        assert_eq!(codex_fast.service_tier.as_deref(), Some("priority"));
        assert!(!codex_fast.service_tier_adjusted);
        assert_eq!(codex_fast.fast_mode, Some(true));
        assert_eq!(codex_fast.supports_fast_mode, Some(true));

        // Codex: unlisted tier falls back to STANDARD_SERVICE_TIER ("default")
        let codex_unlisted = normalize_provider_request_params(&ProviderRequestParamsInput {
            provider: "codex".to_string(),
            model_id: "gpt-5.4-mini".to_string(),
            effort: Some("max".to_string()),
            supported_efforts: Some(vec!["low".to_string(), "high".to_string()]),
            service_tier: Some("priority".to_string()),
            fast_mode: None,
            model_service_tiers: Some(vec![]),
            listed_service_tiers: Some(vec!["priority".to_string()]),
            reported_service_tier: Some("priority".to_string()),
            supports_fast_mode: None,
            max_tokens: None,
            temperature: None,
            top_p: None,
            stop: None,
            official_deepseek_anthropic: false,
        })
        .unwrap();
        assert_eq!(codex_unlisted.service_tier.as_deref(), Some("default"));
        assert!(codex_unlisted.service_tier_adjusted);
        assert_eq!(codex_unlisted.fast_mode, Some(false));
        assert_eq!(codex_unlisted.effort.as_deref(), Some("high"));
        assert!(codex_unlisted.effort_adjusted);

        // DeepSeek: official Anthropic endpoint reconciles "medium" -> "high" (higher-first)
        let deepseek_params = normalize_provider_request_params(&ProviderRequestParamsInput {
            provider: "deepseek".to_string(),
            model_id: "deepseek-flash".to_string(),
            effort: Some("medium".to_string()),
            supported_efforts: None,
            service_tier: None,
            fast_mode: None,
            model_service_tiers: None,
            listed_service_tiers: None,
            reported_service_tier: None,
            supports_fast_mode: None,
            max_tokens: None,
            temperature: None,
            top_p: None,
            stop: None,
            official_deepseek_anthropic: true,
        })
        .unwrap();
        assert_eq!(deepseek_params.effort.as_deref(), Some("high"));
        assert!(deepseek_params.effort_adjusted);
        assert!(deepseek_params.effort_valid);
    }

    #[test]
    fn golden_response_frame_roundtrip_all_four_protocols() {
        let canonical_deltas = vec![
            ModelDelta::Reasoning {
                text: "Check inputs first".to_string(),
            },
            ModelDelta::Text {
                text: "Patch applied.".to_string(),
            },
            ModelDelta::Tool {
                index: 0,
                id: Some("call_1".to_string()),
                name: Some("read_file".to_string()),
                namespace: None,
                arguments: Some(r#"{"path":"src/main.rs"}"#.to_string()),
                custom: None,
            },
            ModelDelta::Usage {
                usage: ModelUsageDelta {
                    input: 120,
                    output: 45,
                    cached: 30,
                    cache_creation: None,
                },
            },
            ModelDelta::Finish {
                reason: "tool_calls".to_string(),
            },
        ];

        for protocol in ["chat-completions", "responses", "anthropic", "gemini"] {
            let encoded = encode_provider_response_frame(&EncodeResponseFrameInput {
                protocol: protocol.to_string(),
                model: "test-model".to_string(),
                response_id: Some("resp_golden_1".to_string()),
                deltas: canonical_deltas.clone(),
            })
            .unwrap();

            let decoded = decode_provider_response_frame(&DecodeResponseFrameInput {
                protocol: protocol.to_string(),
                payload: Some(encoded.payload),
                payload_json: None,
            })
            .unwrap();

            assert_eq!(decoded.protocol, protocol);
            assert!(
                decoded
                    .deltas
                    .iter()
                    .any(|d| matches!(d, ModelDelta::Reasoning { text } if text == "Check inputs first")),
                "missing reasoning delta in {protocol}"
            );
            assert!(
                decoded
                    .deltas
                    .iter()
                    .any(|d| matches!(d, ModelDelta::Text { text } if text == "Patch applied.")),
                "missing text delta in {protocol}"
            );
            assert!(
                decoded.deltas.iter().any(|d| matches!(
                    d,
                    ModelDelta::Tool { id: Some(id), name: Some(name), .. }
                    if id == "call_1" && name == "read_file"
                )),
                "missing tool delta in {protocol}"
            );
            assert!(
                decoded.deltas.iter().any(|d| matches!(
                    d,
                    ModelDelta::Usage { usage }
                    if usage.input == 120 && usage.output == 45 && usage.cached == 30
                )),
                "missing usage delta in {protocol}"
            );
            assert_eq!(
                decoded.deltas.last(),
                Some(&ModelDelta::Finish {
                    reason: "tool_calls".to_string()
                }),
                "wrong finish reason in {protocol}"
            );
        }
    }

    #[test]
    fn rejects_refusal_oversized_and_invalid_cached_usage() {
        let refusal = decode_provider_response_frame(&DecodeResponseFrameInput {
            protocol: "chat-completions".to_string(),
            payload: Some(json!({
                "choices": [{ "message": { "refusal": "Policy refusal" }, "finish_reason": "stop" }]
            })),
            payload_json: None,
        })
        .unwrap_err();
        assert_eq!(refusal.status, 422);

        let bad_usage = decode_provider_response_frame(&DecodeResponseFrameInput {
            protocol: "gemini".to_string(),
            payload: Some(json!({
                "candidates": [{ "content": { "parts": [{ "text": "ok" }] }, "finishReason": "STOP" }],
                "usageMetadata": { "promptTokenCount": 5, "cachedContentTokenCount": 10 }
            })),
            payload_json: None,
        })
        .unwrap_err();
        assert_eq!(bad_usage.status, 502);

        let oversized = decode_provider_response_frame(&DecodeResponseFrameInput {
            protocol: "anthropic".to_string(),
            payload: None,
            payload_json: Some(" ".repeat(MAX_PROTOCOL_PAYLOAD_BYTES + 1)),
        })
        .unwrap_err();
        assert_eq!(oversized.status, 502);
    }

    #[test]
    fn parses_codex_and_cc_switch_model_catalog_pages() {
        let codex_page = parse_codex_model_catalog_page(&CodexModelPageInput {
            response: json!({
                "data": [
                    {
                        "model": "gpt-5.4",
                        "displayName": "GPT-5.4",
                        "isDefault": true,
                        "defaultReasoningEffort": "high",
                        "supportedReasoningEfforts": [
                            { "reasoningEffort": "low", "description": "Fast" },
                            { "reasoningEffort": "xhigh", "description": "Deep" }
                        ],
                        "serviceTiers": [
                            { "id": "priority", "name": "Fast", "description": "Low latency" }
                        ]
                    },
                    {
                        "model": "hidden-model",
                        "hidden": true
                    }
                ],
                "nextCursor": "cursor-2"
            }),
        })
        .unwrap();
        assert!(codex_page.complete);
        assert_eq!(codex_page.next_cursor.as_deref(), Some("cursor-2"));
        assert_eq!(codex_page.models.len(), 1);
        assert_eq!(codex_page.models[0].id, "gpt-5.4");
        assert_eq!(codex_page.models[0].supports_fast_mode, Some(true));
        assert_eq!(codex_page.models[0].efforts[1].label, "Extra high");

        let ds_page = parse_cc_switch_model_catalog_page(&CcSwitchModelPageInput {
            protocol: "anthropic".to_string(),
            payload: json!({
                "data": [
                    { "id": "deepseek-flash" },
                    { "id": "deepseek-chat", "effort": { "supported_levels": [] } }
                ],
                "has_more": false
            }),
            official_deepseek_anthropic: true,
        })
        .unwrap();
        assert_eq!(ds_page.models[0].reasoning_levels, vec!["low", "high", "max"]);
        assert_eq!(ds_page.models[1].reasoning_unavailable, Some(true));

        let gemini_page = parse_cc_switch_model_catalog_page(&CcSwitchModelPageInput {
            protocol: "gemini".to_string(),
            payload: json!({
                "models": [
                    { "name": "models/gemini-2.5-pro", "displayName": "Gemini 2.5 Pro" }
                ],
                "nextPageToken": "page-2"
            }),
            official_deepseek_anthropic: false,
        })
        .unwrap();
        assert!(gemini_page.has_more);
        assert_eq!(gemini_page.next_cursor.as_deref(), Some("page-2"));
        assert_eq!(gemini_page.models[0].id, "gemini-2.5-pro");
    }
}
