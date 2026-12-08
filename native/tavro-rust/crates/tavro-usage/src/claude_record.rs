//! Port of Tavro's Claude transcript parser (Apache-2.0).
use crate::{
    UsageError,
    claude_json::ClaudeObject,
    codex_json::{string, trim_text},
};
use serde::{Deserialize, Serialize};
use serde_json::value::RawValue;

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeTurn {
    pub session_id: String,
    pub timestamp: String,
    pub model: Option<String>,
    pub cwd: Option<String>,
    pub git_branch: Option<String>,
    pub dedupe_key: Option<String>,
    pub input_tokens: f64,
    pub output_tokens: f64,
    pub cache_read_tokens: f64,
    pub cache_write_tokens: f64,
    pub cache_write_1h_tokens: f64,
}

fn present<'a>(value: Option<&&'a RawValue>) -> Option<&'a RawValue> {
    value.copied().filter(|raw| raw.get() != "null")
}

fn text(value: Option<&&RawValue>, field: &str) -> Result<Option<String>, UsageError> {
    present(value)
        .map(|raw| {
            serde_json::from_str(raw.get()).map_err(|_| {
                UsageError::InvalidEvent(format!("Claude {field} must be a string or null"))
            })
        })
        .transpose()
}

fn number(value: Option<&&RawValue>, field: &str) -> Result<f64, UsageError> {
    let Some(raw) = present(value) else {
        return Ok(0.0);
    };
    raw.get()
        .parse::<f64>()
        .ok()
        .filter(|v| v.is_finite())
        .ok_or_else(|| {
            UsageError::InvalidEvent(format!("Claude {field} must be a finite number or null"))
        })
}

pub(crate) fn parse_claude_record(
    line: &[u8],
    fallback: &str,
) -> Result<Option<ClaudeTurn>, UsageError> {
    if memchr::memmem::find(line, b"assistant").is_none() {
        return Ok(None);
    }
    let decoded = String::from_utf8_lossy(line);
    let Ok(record) = serde_json::from_str::<ClaudeObject<'_>>(&decoded) else {
        return Ok(None);
    };
    if string(record.get("type")).as_deref() != Some("assistant") {
        return Ok(None);
    }
    let session_id = text(record.get("sessionId"), "sessionId")?.unwrap_or_else(|| fallback.into());
    let timestamp = text(record.get("timestamp"), "timestamp")?.unwrap_or_default();
    if session_id.is_empty() || timestamp.is_empty() {
        return Ok(None);
    }
    let message = record.child("message")?;
    let usage = message.child("usage")?;
    let input_tokens = number(usage.get("input_tokens"), "input_tokens")?;
    let output_tokens = number(usage.get("output_tokens"), "output_tokens")?;
    let cache_read_tokens = number(
        usage.get("cache_read_input_tokens"),
        "cache_read_input_tokens",
    )?;
    let cache_write_tokens = number(
        usage.get("cache_creation_input_tokens"),
        "cache_creation_input_tokens",
    )?;
    let cache = usage.child("cache_creation")?;
    let cache_write_1h_tokens = number(
        cache.get("ephemeral_1h_input_tokens"),
        "ephemeral_1h_input_tokens",
    )?
    .min(cache_write_tokens);
    let total = input_tokens + output_tokens + cache_read_tokens + cache_write_tokens;
    if !total.is_finite() {
        return Err(UsageError::InvalidEvent(
            "Claude token total overflow".into(),
        ));
    }
    if total <= 0.0 {
        return Ok(None);
    }
    let message_id = text(message.get("id"), "message.id")?.and_then(|s| trim_text(&s));
    let request_id = text(record.get("requestId"), "requestId")?.and_then(|s| trim_text(&s));
    let dedupe_key = match (message_id, request_id) {
        (Some(message), Some(request)) => Some(format!("{message}:{request}")),
        (Some(message), None) => Some(format!("msg:{message}")),
        _ => text(record.get("uuid"), "uuid")?
            .and_then(|s| trim_text(&s))
            .map(|s| format!("uuid:{s}")),
    };
    Ok(Some(ClaudeTurn {
        session_id,
        timestamp,
        dedupe_key,
        model: text(message.get("model"), "model")?,
        cwd: text(record.get("cwd"), "cwd")?,
        git_branch: text(record.get("gitBranch"), "gitBranch")?,
        input_tokens,
        output_tokens,
        cache_read_tokens,
        cache_write_tokens,
        cache_write_1h_tokens,
    }))
}

impl ClaudeTurn {
    pub(crate) fn increase(&mut self, next: &Self) {
        self.input_tokens = self.input_tokens.max(next.input_tokens);
        self.output_tokens = self.output_tokens.max(next.output_tokens);
        self.cache_read_tokens = self.cache_read_tokens.max(next.cache_read_tokens);
        self.cache_write_tokens = self.cache_write_tokens.max(next.cache_write_tokens);
        self.cache_write_1h_tokens = self.cache_write_1h_tokens.max(next.cache_write_1h_tokens);
    }

    pub(crate) fn retained_size(&self) -> usize {
        self.session_id.len()
            + self.timestamp.len()
            + self.model.as_ref().map_or(0, String::len)
            + self.cwd.as_ref().map_or(0, String::len)
            + self.git_branch.as_ref().map_or(0, String::len)
            + self.dedupe_key.as_ref().map_or(0, |s| s.len() * 2)
            + 512
    }
}
