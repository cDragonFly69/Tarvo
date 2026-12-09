// Rust port of Antigravity journal SQLite scanner and turn usage event projection.
// Preserves missing-usage null fields and cost-unknown (costUsd: null) semantics.

use crate::UsageError;
use chrono::{DateTime, Datelike, SecondsFormat, Utc};
use rusqlite::{Connection, OpenFlags, types::ValueRef};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{collections::HashMap, path::Path, time::Duration};

const MAX_SAFE_INTEGER_U64: u64 = 9_007_199_254_740_991;
const MAX_SAFE_INTEGER_F64: f64 = 9_007_199_254_740_991.0;
const MAX_JS_DATE_MILLIS: f64 = 8_640_000_000_000_000.0;
const FIRST_EXTENDED_YEAR_MILLIS: i64 = 253_402_300_800_000;
const FIRST_YEAR_ZERO_MILLIS: i64 = -62_167_219_200_000;
const GREGORIAN_CYCLE_MILLIS: i64 = 146_097 * 86_400_000;
const YEAR_2000_MILLIS: i64 = 946_684_800_000;

struct ReadTransaction<'a>(&'a Connection);

impl Drop for ReadTransaction<'_> {
    fn drop(&mut self) {
        let _ = self.0.execute_batch("ROLLBACK");
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JournalUsageEvent {
    pub id: String,
    pub provider: String,
    pub session_id: String,
    pub timestamp: String,
    pub model: Option<String>,
    pub input_tokens: Option<u64>,
    pub output_tokens: Option<u64>,
    pub cached_input_tokens: Option<u64>,
    pub cache_write_tokens: Option<u64>,
    pub total_tokens: Option<u64>,
    pub cost_usd: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdatedJournalSession {
    pub session_id: String,
    pub stamp: String,
    pub events: Vec<JournalUsageEvent>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JournalScanOutput {
    pub session_order: Vec<String>,
    pub updated_sessions: Vec<UpdatedJournalSession>,
    pub reused_session_ids: Vec<String>,
}

fn js_millis_to_iso(millis_f64: f64) -> Option<String> {
    if !millis_f64.is_finite() || millis_f64.abs() > MAX_JS_DATE_MILLIS {
        return None;
    }
    let millis = millis_f64.trunc() as i64;
    if (FIRST_YEAR_ZERO_MILLIS..FIRST_EXTENDED_YEAR_MILLIS).contains(&millis) {
        return Some(
            DateTime::<Utc>::from_timestamp_millis(millis)?
                .to_rfc3339_opts(SecondsFormat::Millis, true),
        );
    }
    let cycles = (millis - YEAR_2000_MILLIS).div_euclid(GREGORIAN_CYCLE_MILLIS);
    let date = DateTime::<Utc>::from_timestamp_millis(millis - cycles * GREGORIAN_CYCLE_MILLIS)?;
    let year = i64::from(date.year()) + cycles * 400;
    if year < 0 {
        Some(format!(
            "-{:06}{}",
            year.unsigned_abs(),
            date.format("-%m-%dT%H:%M:%S%.3fZ")
        ))
    } else {
        Some(format!(
            "+{:06}{}",
            year,
            date.format("-%m-%dT%H:%M:%S%.3fZ")
        ))
    }
}

fn as_safe_non_negative_int(value: Option<&Value>) -> Option<u64> {
    let val = value?;
    if let Some(u) = val.as_u64() {
        return (u <= MAX_SAFE_INTEGER_U64).then_some(u);
    }
    if let Some(i) = val.as_i64() {
        return (i >= 0 && (i as u64) <= MAX_SAFE_INTEGER_U64).then_some(i as u64);
    }
    let f = val.as_f64()?;
    if f.is_finite() && (0.0..=MAX_SAFE_INTEGER_F64).contains(&f) && f.fract() == 0.0 {
        Some(f as u64)
    } else {
        None
    }
}

fn truncate_utf16_units(input: &str, max_units: usize) -> String {
    let mut units = 0usize;
    let mut end = 0usize;
    for (idx, ch) in input.char_indices() {
        let len = ch.len_utf16();
        if units + len > max_units {
            break;
        }
        units += len;
        end = idx + ch.len_utf8();
    }
    input[..end].to_string()
}

pub fn parse_antigravity_journal_usage_event(
    session_id: &str,
    item_id: &str,
    payload: &Value,
) -> Option<JournalUsageEvent> {
    let item = payload.as_object()?;
    let body = item.get("body").and_then(Value::as_object)?;
    if body.get("kind").and_then(Value::as_str) != Some("turn") {
        return None;
    }
    let state = body.get("state").and_then(Value::as_str)?;
    if !matches!(state, "completed" | "interrupted" | "unverifiable") {
        return None;
    }
    let ts_val = match body.get("completedAt") {
        Some(v) if !v.is_null() => v,
        _ => item.get("observedAt")?,
    };
    let timestamp = js_millis_to_iso(ts_val.as_f64()?)?;

    let usage = body.get("tokenUsage").and_then(Value::as_object);
    let tokens = usage
        .and_then(|u| u.get("tokens"))
        .and_then(Value::as_object);

    let measured_tokens = if usage.and_then(|u| u.get("scope")).and_then(Value::as_str)
        == Some("turn")
    {
        if let Some(t) = tokens {
            match (
                as_safe_non_negative_int(t.get("inputTokens")),
                as_safe_non_negative_int(t.get("cacheReadInputTokens")),
                as_safe_non_negative_int(t.get("cacheCreationInputTokens")),
                as_safe_non_negative_int(t.get("outputTokens")),
            ) {
                (Some(input), Some(cached), Some(cache_write), Some(output)) => {
                    Some((input, cached, cache_write, output))
                }
                _ => None,
            }
        } else {
            None
        }
    } else {
        None
    };

    let (input_tokens, cached_input_tokens, cache_write_tokens, output_tokens, total_tokens) =
        match measured_tokens {
            Some((input, cached, cache_write, output)) => (
                Some(input),
                Some(cached),
                Some(cache_write),
                Some(output),
                Some(
                    input
                        .saturating_add(output)
                        .saturating_add(cached)
                        .saturating_add(cache_write),
                ),
            ),
            None => (None, None, None, None, None),
        };

    let model = usage
        .and_then(|u| u.get("model"))
        .and_then(Value::as_str)
        .map(|s| truncate_utf16_units(s, 256));

    Some(JournalUsageEvent {
        id: format!("{session_id}:{item_id}"),
        provider: "antigravity".to_string(),
        session_id: session_id.to_string(),
        timestamp,
        model,
        input_tokens,
        output_tokens,
        cached_input_tokens,
        cache_write_tokens,
        total_tokens,
        cost_usd: None,
    })
}

fn sqlite_value_to_json(value: ValueRef<'_>) -> Value {
    match value {
        ValueRef::Null => Value::Null,
        ValueRef::Integer(i) => Value::Number(i.into()),
        ValueRef::Real(r) => serde_json::Number::from_f64(r)
            .map(Value::Number)
            .unwrap_or(Value::Null),
        ValueRef::Text(b) | ValueRef::Blob(b) => {
            Value::String(String::from_utf8_lossy(b).into_owned())
        }
    }
}

pub fn scan_antigravity_journal(
    db_path: &Path,
    known_stamps: &HashMap<String, String>,
) -> Result<JournalScanOutput, UsageError> {
    let conn = Connection::open_with_flags(
        db_path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    conn.busy_timeout(Duration::from_millis(100))?;
    conn.execute_batch("PRAGMA query_only = ON; BEGIN;")?;
    let _tx = ReadTransaction(&conn);

    let mut catalog_stmt = conn.prepare(
        "SELECT session.session_id, state.epoch, state.last_sequence \
         FROM agent_session_records session \
         LEFT JOIN journal_chat_state state USING(session_id) \
         WHERE json_extract(session.record_json, '$.provider') = ?",
    )?;
    let mut item_stmt = conn.prepare(
        "SELECT item_id, payload_json FROM journal_items \
         WHERE session_id = ? AND kind = 'turn' AND root = 1 ORDER BY revision ASC",
    )?;

    let mut catalog = Vec::new();
    {
        let mut rows = catalog_stmt.query(["antigravity"])?;
        while let Some(row) = rows.next()? {
            let session_id = match row.get_ref(0)? {
                ValueRef::Text(b) => String::from_utf8_lossy(b).into_owned(),
                ValueRef::Integer(i) => i.to_string(),
                ValueRef::Real(r) => r.to_string(),
                ValueRef::Null => "null".to_string(),
                ValueRef::Blob(b) => String::from_utf8_lossy(b).into_owned(),
            };
            let epoch = sqlite_value_to_json(row.get_ref(1)?);
            let last_sequence = sqlite_value_to_json(row.get_ref(2)?);
            let stamp = serde_json::to_string(&[epoch, last_sequence])
                .map_err(|e| UsageError::InvalidEvent(e.to_string()))?;
            catalog.push((session_id, stamp));
        }
    }

    let mut session_order = Vec::with_capacity(catalog.len());
    let mut updated_sessions = Vec::new();
    let mut reused_session_ids = Vec::new();

    for (session_id, stamp) in catalog {
        session_order.push(session_id.clone());
        if known_stamps.get(&session_id).map(String::as_str) == Some(stamp.as_str()) {
            reused_session_ids.push(session_id);
            continue;
        }
        let mut events: Vec<JournalUsageEvent> = Vec::new();
        let mut positions: HashMap<String, usize> = HashMap::new();
        let mut rows = item_stmt.query([&session_id])?;
        while let Some(row) = rows.next()? {
            let item_id = match row.get_ref(0)? {
                ValueRef::Text(b) => String::from_utf8_lossy(b).into_owned(),
                ValueRef::Integer(i) => i.to_string(),
                ValueRef::Real(r) => r.to_string(),
                ValueRef::Null => "null".to_string(),
                ValueRef::Blob(b) => String::from_utf8_lossy(b).into_owned(),
            };
            let payload_str = match row.get_ref(1)? {
                ValueRef::Text(b) => std::str::from_utf8(b)
                    .map_err(|_| UsageError::InvalidEvent("Invalid UTF-8 in journal payload".into()))?,
                _ => {
                    return Err(UsageError::InvalidEvent(
                        "Invalid journal payload_json".into(),
                    ));
                }
            };
            let payload: Value = serde_json::from_str(payload_str)
                .map_err(|e| UsageError::InvalidEvent(e.to_string()))?;
            if let Some(event) = parse_antigravity_journal_usage_event(&session_id, &item_id, &payload)
            {
                if let Some(&pos) = positions.get(&event.id) {
                    events[pos] = event;
                } else {
                    positions.insert(event.id.clone(), events.len());
                    events.push(event);
                }
            }
        }
        updated_sessions.push(UpdatedJournalSession {
            session_id,
            stamp,
            events,
        });
    }

    Ok(JournalScanOutput {
        session_order,
        updated_sessions,
        reused_session_ids,
    })
}
