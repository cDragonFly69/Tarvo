use crate::{
    UsageError,
    codex_delta::RawUsage,
    codex_json::{Object, trim_text, trimmed},
    jsonl::MAX_EVENT_BYTES,
    provider_record::{OpenCodePricing, ParsedUsageEvent},
    usage_timestamp::positive_millis_iso,
};
use rusqlite::{Row, types::ValueRef};
use serde_json::value::RawValue;
use std::borrow::Cow;

fn number(value: Option<&&RawValue>) -> f64 {
    value
        .and_then(|value| value.get().parse::<f64>().ok())
        .filter(|n| n.is_finite())
        .unwrap_or(0.0)
}

fn object_source<'a>(value: Option<&&'a RawValue>) -> Option<Cow<'a, str>> {
    let raw = value?.get();
    if raw.starts_with('"') {
        serde_json::from_str::<String>(raw).ok().map(Cow::Owned)
    } else {
        Some(Cow::Borrowed(raw))
    }
}

fn object<'a>(raw: Option<&'a str>) -> Option<Object<'a>> {
    serde_json::from_str(raw?).ok()
}

fn text<'a>(row: &'a Row<'_>, column: &str) -> Result<Option<&'a str>, UsageError> {
    match row.get_ref(column)? {
        ValueRef::Text(value) => std::str::from_utf8(value)
            .map(Some)
            .map_err(|_| UsageError::InvalidEvent(format!("OpenCode {column} is not UTF-8"))),
        _ => Ok(None),
    }
}

fn sql_number(row: &Row<'_>, column: &str) -> Result<f64, UsageError> {
    Ok(match row.get_ref(column)? {
        ValueRef::Integer(value) => value as f64,
        ValueRef::Real(value) if value.is_finite() => value,
        _ => 0.0,
    })
}

fn trimmed_text(text: Option<&str>) -> Option<String> {
    trim_text(text?)
}

fn model(data: Option<&Object<'_>>, session_model: Option<&str>) -> Option<String> {
    let get = |name| data.and_then(|data| data.get(name));
    if let Some(model) = trimmed(get("modelID")).or_else(|| trimmed(get("modelId"))) {
        return Some(
            trimmed(get("providerID"))
                .or_else(|| trimmed(get("providerId")))
                .map_or_else(|| model.clone(), |provider| format!("{provider}/{model}")),
        );
    }
    let model_source = object_source(get("model"));
    let model = object(model_source.as_deref()).or_else(|| object(session_model))?;
    let id = trimmed(model.get("modelID")).or_else(|| trimmed(model.get("id")))?;
    Some(
        trimmed(model.get("providerID"))
            .map_or_else(|| id.clone(), |provider| format!("{provider}/{id}")),
    )
}

fn millis(number: f64) -> Option<f64> {
    (number > 0.0).then_some(if number < 10_000_000_000.0 {
        number * 1000.0
    } else {
        number
    })
}

fn event(
    row: &Row<'_>,
    data: Option<&Object<'_>>,
    tokens: RawUsage,
    written: f64,
    cost: Option<f64>,
    session: bool,
) -> Result<Option<ParsedUsageEvent>, UsageError> {
    if tokens.input_tokens
        + tokens.output_tokens
        + tokens.reasoning_output_tokens
        + tokens.cached_input_tokens
        + tokens.total_tokens
        <= 0.0
    {
        return Ok(None);
    }
    let time_source = object_source(data.and_then(|data| data.get("time")));
    let time = object(time_source.as_deref());
    let time_number = |name| number(time.as_ref().and_then(|time| time.get(name)));
    let timestamp = millis(time_number("completed"))
        .or_else(|| millis(time_number("created")))
        .or(millis(sql_number(row, "time_updated")?))
        .or(millis(sql_number(row, "time_created")?));
    let Some(timestamp) = timestamp else {
        return Ok(None);
    };
    let timestamp = positive_millis_iso(timestamp).ok_or_else(|| {
        UsageError::InvalidEvent("OpenCode timestamp is outside JavaScript Date range".into())
    })?;
    let path_source = object_source(data.and_then(|data| data.get("path")));
    let path = object(path_source.as_deref());
    let cwd = trimmed(path.as_ref().and_then(|path| path.get("cwd")))
        .or(trimmed_text(text(row, "directory")?))
        .or(trimmed_text(text(row, "worktree")?));
    Ok(Some(ParsedUsageEvent {
        session_id: row.get("session_id")?,
        timestamp,
        event_key: String::new(),
        cwd,
        model: model(data, text(row, "session_model")?),
        tokens,
        codex: None,
        opencode: Some(OpenCodePricing {
            time_precision: if session { "session" } else { "event" },
            estimated_cost_usd: cost,
            cache_write_input_tokens: written,
        }),
    }))
}

pub(crate) fn parse_row(
    row: &Row<'_>,
    session: bool,
) -> Result<Option<ParsedUsageEvent>, UsageError> {
    let bytes = (0..row.as_ref().column_count()).try_fold(0usize, |size, index| {
        Ok::<_, rusqlite::Error>(
            size + match row.get_ref(index)? {
                ValueRef::Text(s) | ValueRef::Blob(s) => s.len(),
                _ => 8,
            },
        )
    })?;
    if bytes > MAX_EVENT_BYTES {
        return Err(UsageError::InvalidEvent(
            "OpenCode row exceeds 8 MiB".into(),
        ));
    }
    if session {
        let uncached = sql_number(row, "tokens_input")?;
        let output = sql_number(row, "tokens_output")?;
        let reasoning = sql_number(row, "tokens_reasoning")?;
        let read = sql_number(row, "tokens_cache_read")?;
        let written = sql_number(row, "tokens_cache_write")?;
        let input = uncached + (read + written);
        let explicit = uncached + output + reasoning + read + written;
        let cost = match row.get_ref("cost")? {
            ValueRef::Integer(n) if n >= 0 => Some(n as f64),
            ValueRef::Real(n) if n.is_finite() && n >= 0.0 => Some(n),
            _ => None,
        };
        return event(
            row,
            None,
            RawUsage {
                input_tokens: input,
                cached_input_tokens: read + written,
                output_tokens: output,
                reasoning_output_tokens: reasoning,
                total_tokens: explicit.max(input + output + reasoning),
            },
            written,
            cost,
            true,
        );
    }
    let Some(data) = object(text(row, "data")?) else {
        return Ok(None);
    };
    let tokens_source = object_source(data.get("tokens"));
    let Some(tokens) = object(tokens_source.as_deref()) else {
        return Ok(None);
    };
    let cache_source = object_source(tokens.get("cache"));
    let cache = object(cache_source.as_deref());
    let written = number(cache.as_ref().and_then(|cache| cache.get("write")));
    let cached = number(cache.as_ref().and_then(|cache| cache.get("read"))) + written;
    let input = number(tokens.get("input")) + cached;
    let output = number(tokens.get("output"));
    let reasoning = number(tokens.get("reasoning"));
    let cost = data
        .get("cost")
        .and_then(|v| v.get().parse::<f64>().ok())
        .filter(|n| n.is_finite() && *n >= 0.0);
    event(
        row,
        Some(&data),
        RawUsage {
            input_tokens: input,
            cached_input_tokens: cached,
            output_tokens: output,
            reasoning_output_tokens: reasoning,
            total_tokens: number(tokens.get("total")).max(input + output + reasoning),
        },
        written,
        cost,
        false,
    )
}
