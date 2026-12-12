use crate::{
    HistoryError,
    hermes_conversations::{HermesConversation, read_hermes_conversation},
    hermes_sqlite::{HermesSchema, ReadTransaction, open_hermes_readonly, read_hermes_schema},
};
use rusqlite::{Connection, Row, params_from_iter, types::ValueRef};
use serde::Serialize;
use serde_json::Value;
use std::{collections::HashMap, path::Path};

const BLOCK_TEXT_LIMIT: usize = 64 * 1024;
const TRANSCRIPT_BYTES: usize = 24 * 1024 * 1024;
const BODY_BATCH: usize = 200;
const CONTENT_JSON_PREFIX: &str = "\u{0000}json:";

const MULTIMODAL: &str = "substr(CAST(m.content AS BLOB), 1, 6) = x'006a736f6e3a'";
const PARTS: &str = "CAST(substr(CAST(m.content AS BLOB), 7) AS TEXT)";
const MULTIMODAL_CONTENT: &str = "char(0) || 'json:' || (SELECT json_group_array(CASE WHEN p.type = 'object' AND json_extract(p.value, '$.type') = 'image_url' THEN json_object('type', 'image_url') ELSE p.value END ORDER BY p.key) FROM json_each(CAST(substr(CAST(m.content AS BLOB), 7) AS TEXT)) p)";

struct MessageIdentity {
    id: i64,
    role: String,
    timestamp: f64,
    active: i64,
    compacted: i64,
    display_order: Option<i64>,
    message_uid: Option<String>,
    session_id: String,
}

struct MessageRow {
    id: i64,
    session_id: String,
    role: String,
    content: Option<String>,
    tool_calls: Option<String>,
    tool_call_id: Option<String>,
    reasoning: Option<String>,
    timestamp: f64,
}

#[derive(Serialize)]
#[serde(tag = "type")]
pub enum HermesChatBlock {
    #[serde(rename = "text")]
    Text { text: String },
    #[serde(rename = "tool-call")]
    ToolCall {
        name: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        input: Option<Value>,
        #[serde(rename = "callId", skip_serializing_if = "Option::is_none")]
        call_id: Option<String>,
    },
    #[serde(rename = "tool-result")]
    ToolResult {
        output: String,
        #[serde(rename = "callId", skip_serializing_if = "Option::is_none")]
        call_id: Option<String>,
    },
}

#[derive(Serialize)]
pub struct HermesChatMessage {
    pub id: String,
    pub role: &'static str,
    pub blocks: Vec<HermesChatBlock>,
    pub timestamp: Value,
    pub source: &'static str,
}

fn opt_f64(row: &Row<'_>, idx: usize) -> Result<Option<f64>, rusqlite::Error> {
    match row.get_ref(idx)? {
        ValueRef::Null => Ok(None),
        ValueRef::Integer(i) => Ok(Some(i as f64)),
        ValueRef::Real(r) => Ok(Some(r)),
        _ => Ok(None),
    }
}

fn opt_i64(row: &Row<'_>, idx: usize) -> Result<Option<i64>, rusqlite::Error> {
    match row.get_ref(idx)? {
        ValueRef::Null => Ok(None),
        ValueRef::Integer(i) => Ok(Some(i)),
        ValueRef::Real(r) if r.is_finite() => Ok(Some(r as i64)),
        _ => Ok(None),
    }
}

fn opt_string(row: &Row<'_>, idx: usize) -> Result<Option<String>, rusqlite::Error> {
    match row.get_ref(idx)? {
        ValueRef::Null => Ok(None),
        ValueRef::Text(bytes) => Ok(Some(String::from_utf8_lossy(bytes).into_owned())),
        ValueRef::Blob(bytes) => Ok(Some(String::from_utf8_lossy(bytes).into_owned())),
        _ => Ok(None),
    }
}

fn js_number_value(val: f64) -> Value {
    if !val.is_finite() {
        return Value::Null;
    }
    if val.fract() == 0.0 && val >= (i64::MIN as f64) && val <= (i64::MAX as f64) {
        return Value::Number((val as i64).into());
    }
    serde_json::Number::from_f64(val)
        .map(Value::Number)
        .unwrap_or(Value::Null)
}

fn slice_at_utf16_limit(text: &str, max_units: usize) -> &str {
    let mut units = 0;
    for (idx, ch) in text.char_indices() {
        let len = ch.len_utf16();
        if units + len > max_units {
            return &text[..idx];
        }
        units += len;
    }
    text
}

fn bounded(text: &str) -> String {
    slice_at_utf16_limit(text, BLOCK_TEXT_LIMIT).to_string()
}

fn read_message_identities(
    conn: &Connection,
    schema: &HermesSchema,
    conversation: &HermesConversation,
) -> Result<Vec<MessageIdentity>, HistoryError> {
    let has = |col: &str| schema.messages.contains(col);
    let active_col = if has("active") {
        "m.active"
    } else {
        "1 AS active"
    };
    let compacted_col = if has("compacted") {
        "m.compacted"
    } else {
        "0 AS compacted"
    };
    let display_order_col = if has("display_order") {
        "m.display_order"
    } else {
        "NULL AS display_order"
    };
    let message_uid_col = if has("message_uid") {
        "m.message_uid"
    } else {
        "NULL AS message_uid"
    };
    let sql = format!(
        "SELECT m.id, m.session_id, m.role, m.timestamp, {active_col}, {compacted_col}, {display_order_col}, {message_uid_col}
         FROM messages m
         WHERE m.session_id = ? AND m.role IN ('user', 'assistant', 'tool') {}
         ORDER BY m.id",
        schema.model_only_clause()
    );
    let mut stmt = conn.prepare(&sql)?;
    let mut out = Vec::new();
    for segment in &conversation.segments {
        let mut rows = stmt.query([&segment.id])?;
        while let Some(row) = rows.next()? {
            out.push(MessageIdentity {
                id: row.get(0)?,
                session_id: row.get(1)?,
                role: row.get(2)?,
                timestamp: opt_f64(row, 3)?.unwrap_or(0.0),
                active: opt_i64(row, 4)?.unwrap_or(1),
                compacted: opt_i64(row, 5)?.unwrap_or(0),
                display_order: opt_i64(row, 6)?,
                message_uid: opt_string(row, 7)?,
            });
        }
    }
    Ok(out)
}

fn shown_copy(current: Option<usize>, next_idx: usize, identities: &[MessageIdentity]) -> usize {
    let Some(curr_idx) = current else {
        return next_idx;
    };
    let curr = &identities[curr_idx];
    let next = &identities[next_idx];
    if curr.role == "tool"
        && curr.active == 0
        && curr.compacted == 1
        && next.active == 1
        && next.display_order.unwrap_or(0) > curr.display_order.unwrap_or(0)
    {
        return curr_idx;
    }
    if next.active >= curr.active {
        next_idx
    } else {
        curr_idx
    }
}

struct DisplayGroup {
    shown: Option<usize>,
    newest_removed: bool,
}

fn displayed_messages(identities: &[MessageIdentity]) -> Vec<&MessageIdentity> {
    let mut groups: Vec<DisplayGroup> = Vec::new();
    let mut group_of: HashMap<String, usize> = HashMap::new();

    for (idx, row) in identities.iter().enumerate() {
        let removed = row.active == 0 && row.compacted == 0;
        let mut keys = Vec::new();
        if let Some(order) = row.display_order {
            keys.push(format!("slot:{}:{order}", row.session_id));
        }
        if let Some(uid) = row.message_uid.as_deref().filter(|u| !u.is_empty()) {
            keys.push(format!("uid:{uid}"));
        }
        if keys.is_empty() {
            let ts_str = js_number_value(row.timestamp).to_string();
            keys.push(format!("copy:{}:{ts_str}", row.role));
        }
        let group_idx = keys
            .iter()
            .find_map(|key| group_of.get(key).copied())
            .unwrap_or_else(|| {
                let next_group = groups.len();
                groups.push(DisplayGroup {
                    shown: None,
                    newest_removed: false,
                });
                next_group
            });
        for key in keys {
            group_of.insert(key, group_idx);
        }
        let group = &mut groups[group_idx];
        group.newest_removed = removed;
        if !removed {
            group.shown = Some(shown_copy(group.shown, idx, identities));
        }
    }

    groups
        .into_iter()
        .filter_map(|g| {
            if !g.newest_removed {
                g.shown.map(|idx| &identities[idx])
            } else {
                None
            }
        })
        .collect()
}

fn body_columns(schema: &HermesSchema) -> String {
    let has = |col: &str| schema.messages.contains(col);
    let reasoning_cols: Vec<String> = ["reasoning_content", "reasoning"]
        .into_iter()
        .filter(|c| has(c))
        .map(|c| format!("m.{c}"))
        .collect();
    let reasoning_col = match reasoning_cols.len() {
        0 => "NULL".to_string(),
        1 => reasoning_cols[0].clone(),
        _ => format!("COALESCE({})", reasoning_cols.join(", ")),
    };
    let multimodal_array = format!(
        "CASE WHEN {MULTIMODAL} AND json_valid({PARTS}) THEN json_type({PARTS}) = 'array' ELSE 0 END"
    );
    let plain_content = format!("substr(m.content, 1, {BLOCK_TEXT_LIMIT})");
    let tool_calls = if has("tool_calls") {
        "m.tool_calls"
    } else {
        "NULL AS tool_calls"
    };
    let tool_call_id = if has("tool_call_id") {
        "m.tool_call_id"
    } else {
        "NULL AS tool_call_id"
    };
    let reasoning_expr = if reasoning_cols.is_empty() {
        reasoning_col
    } else {
        format!("substr({reasoning_col}, 1, {BLOCK_TEXT_LIMIT})")
    };
    format!(
        "m.id, m.session_id, m.role, m.timestamp,
         CASE WHEN {multimodal_array} THEN {MULTIMODAL_CONTENT} ELSE {plain_content} END AS content,
         {tool_calls}, {tool_call_id}, {reasoning_expr} AS reasoning"
    )
}

fn read_body_batch(
    conn: &Connection,
    columns: &str,
    batch: &[&MessageIdentity],
) -> Result<Vec<MessageRow>, HistoryError> {
    let placeholders = vec!["?"; batch.len()].join(",");
    let sql = format!("SELECT {columns} FROM messages m WHERE m.id IN ({placeholders})");
    let mut stmt = conn.prepare(&sql)?;
    let ids = batch.iter().map(|r| r.id);
    let mut rows = stmt.query(params_from_iter(ids))?;
    let mut by_id = HashMap::with_capacity(batch.len());
    while let Some(row) = rows.next()? {
        let msg = MessageRow {
            id: row.get(0)?,
            session_id: row.get(1)?,
            role: row.get(2)?,
            timestamp: opt_f64(row, 3)?.unwrap_or(0.0),
            content: opt_string(row, 4)?,
            tool_calls: opt_string(row, 5)?,
            tool_call_id: opt_string(row, 6)?,
            reasoning: opt_string(row, 7)?,
        };
        by_id.insert(msg.id, msg);
    }
    Ok(batch.iter().filter_map(|r| by_id.remove(&r.id)).collect())
}

fn decoded_content(raw: Option<&str>) -> Value {
    let Some(content) = raw else {
        return Value::Null;
    };
    if let Some(json_part) = content.strip_prefix(CONTENT_JSON_PREFIX)
        && let Ok(parsed) = serde_json::from_str::<Value>(json_part)
    {
        return parsed;
    }
    Value::String(content.to_string())
}

fn text_parts(content: &Value) -> Vec<String> {
    let slice = match content {
        Value::Array(arr) => arr.as_slice(),
        single => std::slice::from_ref(single),
    };
    let mut out = Vec::new();
    for part in slice {
        if let Some(obj) = part.as_object() {
            let kind = obj.get("type").and_then(Value::as_str);
            if kind == Some("image_url") {
                out.push("[image]".to_string());
                continue;
            }
            if kind == Some("text")
                && let Some(text) = obj.get("text").and_then(Value::as_str)
                && !text.trim().is_empty()
            {
                out.push(bounded(text));
            }
        } else if let Some(text) = part.as_str()
            && !text.trim().is_empty()
        {
            out.push(bounded(text));
        }
    }
    out
}

fn tool_call_blocks(tool_calls: Option<&str>) -> Vec<HermesChatBlock> {
    let Some(raw) = tool_calls.filter(|s| !s.is_empty()) else {
        return Vec::new();
    };
    let Ok(Value::Array(calls)) = serde_json::from_str::<Value>(raw) else {
        return Vec::new();
    };
    let mut blocks = Vec::new();
    for call in calls {
        let Some(record) = call.as_object() else {
            continue;
        };
        let Some(fn_obj) = record.get("function").and_then(Value::as_object) else {
            continue;
        };
        let Some(name) = fn_obj.get("name").and_then(Value::as_str) else {
            continue;
        };
        let input = match fn_obj.get("arguments") {
            None => None,
            Some(Value::String(arg_str)) => {
                let parsed = serde_json::from_str::<Value>(arg_str)
                    .ok()
                    .filter(|v| v.is_object());
                Some(parsed.unwrap_or_else(|| Value::String(arg_str.clone())))
            }
            Some(other) => Some(other.clone()),
        };
        let call_id = record
            .get("id")
            .and_then(Value::as_str)
            .map(ToString::to_string);
        blocks.push(HermesChatBlock::ToolCall {
            name: name.to_string(),
            input,
            call_id,
        });
    }
    blocks
}

fn hermes_chat_messages(row: MessageRow) -> Vec<HermesChatMessage> {
    let base_id = format!("{}:{}", row.session_id, row.id);
    let timestamp = js_number_value(row.timestamp * 1000.0);
    let content = decoded_content(row.content.as_deref());

    if row.role == "tool" {
        let raw_output = match &content {
            Value::Array(_) => text_parts(&content).join("\n"),
            Value::String(s) => s.clone(),
            Value::Null => serde_json::to_string("").unwrap_or_default(),
            other => serde_json::to_string(other).unwrap_or_default(),
        };
        let output = bounded(&raw_output);
        let call_id = row.tool_call_id.filter(|s| !s.is_empty());
        return vec![HermesChatMessage {
            id: base_id,
            role: "tool",
            blocks: vec![HermesChatBlock::ToolResult { output, call_id }],
            timestamp,
            source: "transcript",
        }];
    }

    if row.role != "user" && row.role != "assistant" {
        return Vec::new();
    }
    let role: &'static str = if row.role == "user" {
        "user"
    } else {
        "assistant"
    };

    let text: Vec<HermesChatBlock> = text_parts(&content)
        .into_iter()
        .map(|part| HermesChatBlock::Text { text: part })
        .collect();
    let calls = if role == "assistant" {
        tool_call_blocks(row.tool_calls.as_deref())
    } else {
        Vec::new()
    };
    let has_reasoning_nonempty = row
        .reasoning
        .as_deref()
        .is_some_and(|r| !r.trim().is_empty());
    let parts = usize::from(has_reasoning_nonempty) + usize::from(!text.is_empty()) + calls.len();
    let msg_id = |suffix: &str| {
        if parts > 1 {
            format!("{base_id}:{suffix}")
        } else {
            base_id.clone()
        }
    };

    let mut messages = Vec::new();
    if role == "assistant"
        && has_reasoning_nonempty
        && let Some(reasoning) = row.reasoning.as_deref()
    {
        messages.push(HermesChatMessage {
            id: msg_id("reasoning"),
            role: "reasoning",
            blocks: vec![HermesChatBlock::Text {
                text: bounded(reasoning),
            }],
            timestamp: timestamp.clone(),
            source: "transcript",
        });
    }
    if !text.is_empty() {
        messages.push(HermesChatMessage {
            id: msg_id("text"),
            role,
            blocks: text,
            timestamp: timestamp.clone(),
            source: "transcript",
        });
    }
    for (index, call) in calls.into_iter().enumerate() {
        messages.push(HermesChatMessage {
            id: msg_id(&format!("call:{index}")),
            role: "assistant",
            blocks: vec![call],
            timestamp: timestamp.clone(),
            source: "transcript",
        });
    }
    messages
}

pub fn read_hermes_chat_transcript(
    db_path: &Path,
    session_id: &str,
) -> Result<Option<Vec<HermesChatMessage>>, HistoryError> {
    let conn = open_hermes_readonly(db_path)?;
    let _tx = ReadTransaction::begin(&conn)?;
    let Some(schema) = read_hermes_schema(&conn)? else {
        return Ok(None);
    };
    let Some(conversation) = read_hermes_conversation(&conn, &schema, session_id)? else {
        return Ok(None);
    };
    let identities = read_message_identities(&conn, &schema, &conversation)?;
    let mut newest_first = displayed_messages(&identities);
    newest_first.reverse();

    let columns = body_columns(&schema);
    let mut rows_of_messages: Vec<Vec<HermesChatMessage>> = Vec::new();
    let mut total_bytes: usize = 0;

    'outer: for batch in newest_first.chunks(BODY_BATCH) {
        let body_rows = read_body_batch(&conn, &columns, batch)?;
        for row in body_rows {
            let messages = hermes_chat_messages(row);
            for msg in &messages {
                total_bytes += serde_json::to_string(msg)?.len();
            }
            if total_bytes > TRANSCRIPT_BYTES && !rows_of_messages.is_empty() {
                break 'outer;
            }
            rows_of_messages.push(messages);
        }
    }

    rows_of_messages.reverse();
    Ok(Some(rows_of_messages.into_iter().flatten().collect()))
}
