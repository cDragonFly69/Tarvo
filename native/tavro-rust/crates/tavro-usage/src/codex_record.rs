use crate::codex_delta::{RawUsage, Resolution, resolve};
use crate::codex_json::{Object, object, string, trimmed};
use crate::provider_record::{CodexPricing, ParsedUsageEvent};
use serde::{Deserialize, Deserializer, Serialize};

const LONG_CONTEXT_THRESHOLD: f64 = 272_000.0;

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CodexContext {
    pub session_id: String,
    pub session_cwd: Option<String>,
    pub current_cwd: Option<String>,
    pub current_model: Option<String>,
    #[serde(
        default,
        deserialize_with = "present_turn_id",
        skip_serializing_if = "Option::is_none"
    )]
    pub current_turn_id: Option<Option<String>>,
    pub previous_totals: Option<RawUsage>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub total_only_baseline_pending: Option<bool>,
}

fn present_turn_id<'de, D: Deserializer<'de>>(d: D) -> Result<Option<Option<String>>, D::Error> {
    Option::<String>::deserialize(d).map(Some)
}

fn model(value: &Object<'_>, info: Option<&Object<'_>>) -> Option<String> {
    trimmed(value.get("model"))
        .or_else(|| trimmed(value.get("model_name")))
        .or_else(|| {
            let info = info?;
            trimmed(info.get("model"))
                .or_else(|| trimmed(info.get("model_name")))
                .or_else(|| trimmed(object(info.get("metadata"))?.get("model")))
        })
        .or_else(|| trimmed(object(value.get("metadata"))?.get("model")))
}

pub fn parse_codex_record(line: &[u8], context: &mut CodexContext) -> Option<ParsedUsageEvent> {
    let decoded = String::from_utf8_lossy(line);
    let record: Object<'_> = serde_json::from_str(&decoded).ok()?;
    let kind = string(record.get("type"))?;
    if !matches!(kind.as_str(), "session_meta" | "turn_context" | "event_msg") {
        return None;
    }
    let raw_payload = record.get("payload")?;
    if matches!(raw_payload.get(), "null" | "false" | "0" | "\"\"") {
        return None;
    }
    let payload = object(Some(raw_payload)).unwrap_or_default();
    match kind.as_str() {
        "session_meta" => {
            context.session_id =
                trimmed(payload.get("id")).unwrap_or_else(|| context.session_id.clone());
            context.session_cwd = trimmed(payload.get("cwd"));
            if context.current_cwd.as_ref().is_none_or(|s| s.is_empty())
                && context.session_cwd.is_some()
            {
                context.current_cwd.clone_from(&context.session_cwd);
            }
            if trimmed(payload.get("forked_from_id")).is_some()
                && context.previous_totals.is_none()
            {
                context.total_only_baseline_pending = Some(true);
            }
            return None;
        }
        "turn_context" => {
            context.current_turn_id = Some(trimmed(payload.get("turn_id")));
            context.current_cwd = trimmed(payload.get("cwd"))
                .or_else(|| context.current_cwd.clone())
                .or_else(|| context.session_cwd.clone());
            context.current_model = model(&payload, object(payload.get("info")).as_ref())
                .or_else(|| context.current_model.clone());
            return None;
        }
        "event_msg" if string(payload.get("type")).as_deref() == Some("token_count") => {}
        _ => return None,
    }
    let timestamp = string(record.get("timestamp")).filter(|s| !s.is_empty())?;
    let info = payload.get("info")?;
    if !info.get().starts_with(['{', '[']) {
        return None;
    }
    let info = object(Some(info)).unwrap_or_default();
    let total = RawUsage::normalize(info.get("total_token_usage"));
    let last = RawUsage::normalize(info.get("last_token_usage"));
    if context.total_only_baseline_pending == Some(true) {
        context.total_only_baseline_pending = Some(false);
        if total.is_some() && last.is_none() && context.previous_totals.is_none() {
            context.previous_totals = total;
            return None;
        }
    }
    let (mut delta, next) = match resolve(total, last, context.previous_totals)? {
        Resolution::Baseline(next) => {
            context.previous_totals = Some(next);
            return None;
        }
        Resolution::Event { delta, next } => (delta, next),
    };
    // Never clamp positive cached_input_tokens down to input_tokens: non-inclusive providers
    // (e.g. CC Switch) report uncached input in input_tokens and cached read separately.
    if delta.input_tokens >= 0.0 && delta.cached_input_tokens > delta.input_tokens {
        let total_input = delta.input_tokens + delta.cached_input_tokens;
        if delta.total_tokens <= delta.input_tokens + delta.output_tokens {
            delta.total_tokens = total_input + delta.output_tokens;
        }
        delta.input_tokens = total_input;
    } else if delta.input_tokens < 0.0 || delta.cached_input_tokens < 0.0 {
        delta.cached_input_tokens = delta.cached_input_tokens.min(delta.input_tokens);
    }
    if delta.is_zero() {
        return None;
    }
    context.previous_totals = next;
    let long = last.is_some() && delta.input_tokens > LONG_CONTEXT_THRESHOLD;
    let model = model(&payload, Some(&info)).or_else(|| context.current_model.clone());
    let identity = if total.is_some() {
        context
            .current_turn_id
            .as_ref()
            .and_then(|s| s.as_deref())
            .filter(|s| !s.is_empty())
            .unwrap_or(&timestamp)
    } else {
        &timestamp
    };
    let event_key = format!(
        "{}|{}|{}",
        identity,
        total.map(RawUsage::tuple).unwrap_or_default(),
        last.map(RawUsage::tuple).unwrap_or_default()
    );
    Some(ParsedUsageEvent {
        opencode: None,
        session_id: context.session_id.clone(),
        timestamp,
        event_key,
        cwd: context
            .current_cwd
            .clone()
            .or_else(|| context.session_cwd.clone()),
        tokens: delta,
        codex: Some(CodexPricing {
            has_inferred_pricing: model.is_none(),
            long_context_input_tokens: if long { delta.input_tokens } else { 0.0 },
            long_context_cached_input_tokens: if long { delta.cached_input_tokens } else { 0.0 },
            long_context_output_tokens: if long { delta.output_tokens } else { 0.0 },
        }),
        model,
    })
}
