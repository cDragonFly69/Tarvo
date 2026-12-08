use crate::{
    UsageError,
    codex_delta::{RawUsage, js_number},
    codex_json::{Object, object, string, trimmed},
    provider_record::{MAX_PARSED_EVENT_BYTES, ParsedUsageEvent},
    usage_timestamp::positive_millis_iso,
};
use serde::{Deserialize, Serialize};
use serde_json::value::RawValue;

const LINE_MARKERS: [&[u8]; 5] = [
    b"model_completed",
    b"runtime.session.metadata",
    b"runtime.session.route_facts",
    b"run.model.configured",
    b"runtime.model_reconfigure.completed",
];

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MuseContext {
    pub session_id: String,
    pub cwd: Option<String>,
    pub current_model: Option<String>,
}

fn number(value: Option<&&RawValue>) -> f64 {
    value
        .and_then(|v| v.get().parse::<f64>().ok())
        .filter(|n| n.is_finite())
        .unwrap_or(0.0)
}

fn recorded_at_iso(value: f64) -> Option<String> {
    (value > 0.0)
        .then(|| positive_millis_iso((value / 1000.0).floor()))
        .flatten()
}

fn parse_entry(entry: &Object<'_>, context: &mut MuseContext) -> Option<ParsedUsageEvent> {
    let kind = string(entry.get("payload_type"))?;
    let payload = object(entry.get("payload"))?;
    if let Some(record) = object(payload.get("record")) {
        match kind.as_str() {
            "runtime.session.metadata" => {
                context.cwd = trimmed(record.get("workspace_root")).or_else(|| context.cwd.clone());
                if context.current_model.is_none() {
                    context.current_model = trimmed(record.get("model_id"));
                }
            }
            "runtime.session.route_facts" if context.cwd.is_none() => {
                context.cwd = trimmed(record.get("cwd"))
            }
            "run.model.configured" => {
                context.current_model =
                    trimmed(record.get("model_id")).or_else(|| context.current_model.clone())
            }
            "runtime.model_reconfigure.completed" => {
                if let Some(effective) = object(record.get("effective")) {
                    context.current_model = trimmed(effective.get("model_id"))
                        .or_else(|| context.current_model.clone());
                }
            }
            _ => {}
        }
    }
    if kind != "runtime.session" {
        return None;
    }
    let event = object(payload.get("event"))?;
    if string(event.get("kind")).as_deref() != Some("model_completed") {
        return None;
    }
    let usage = object(event.get("usage"))?;
    let recorded_at = number(entry.get("recorded_at"));
    let timestamp = recorded_at_iso(recorded_at)?;
    let input = number(usage.get("input_tokens"));
    let output = number(usage.get("output_tokens"));
    let cached = number(usage.get("cached_tokens"));
    let cached = if cached == 0.0 {
        number(usage.get("cache_read_tokens"))
    } else {
        cached
    }
    .min(input);
    let reasoning = number(usage.get("reasoning_tokens")).min(output);
    if input + output == 0.0 {
        return None;
    }
    Some(ParsedUsageEvent {
        opencode: None,
        session_id: context.session_id.clone(),
        timestamp,
        event_key: [recorded_at, input, cached, output, reasoning]
            .map(js_number)
            .join(":"),
        cwd: context.cwd.clone(),
        model: trimmed(event.get("model")).or_else(|| context.current_model.clone()),
        tokens: RawUsage {
            input_tokens: input,
            cached_input_tokens: cached,
            output_tokens: output,
            reasoning_output_tokens: reasoning,
            total_tokens: input + output,
        },
        codex: None,
    })
}

pub fn parse_muse_record(
    line: &[u8],
    context: &mut MuseContext,
) -> Result<Vec<ParsedUsageEvent>, UsageError> {
    if !LINE_MARKERS
        .iter()
        .any(|marker| memchr::memmem::find(line, marker).is_some())
    {
        return Ok(Vec::new());
    }
    let decoded = String::from_utf8_lossy(line);
    let Ok(entry) = serde_json::from_str::<Object<'_>>(&decoded) else {
        return Ok(Vec::new());
    };
    let children = entry
        .get("children")
        .and_then(|v| serde_json::from_str::<Vec<&RawValue>>(v.get()).ok());
    let Some(children) = children else {
        return Ok(parse_entry(&entry, context).into_iter().collect());
    };
    let mut events = Vec::new();
    let mut retained_bytes = 0;
    for child in children {
        let Some(child) = object(Some(&child)) else {
            continue;
        };
        let Some(raw) = child.get("record_json") else {
            continue;
        };
        let text;
        let raw = if raw.get().starts_with('"') {
            let Some(value) = string(Some(raw)) else {
                continue;
            };
            text = value;
            &text
        } else {
            raw.get()
        };
        let Ok(entry) = serde_json::from_str::<Object<'_>>(raw) else {
            continue;
        };
        if let Some(event) = parse_entry(&entry, context) {
            retained_bytes += event.retained_size();
            if retained_bytes > MAX_PARSED_EVENT_BYTES {
                return Err(UsageError::InvalidEvent(
                    "Muse retained frame exceeds the 16 MiB decoded-event limit".into(),
                ));
            }
            events.push(event);
        }
    }
    Ok(events)
}
