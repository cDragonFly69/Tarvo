use crate::HistoryError;
use rusqlite::{Connection, OpenFlags, params_from_iter};
use serde_json::{Map, Value, json};
use std::{
    collections::{HashMap, HashSet},
    time::Duration,
};

const BUSY_TIMEOUT_MS: u64 = 1_500;
const BLOCK_TEXT_LIMIT: usize = 64 * 1024;
const TRANSCRIPT_BYTES: usize = 24 * 1024 * 1024;
const BODY_BATCH: usize = 200;
const CONTENT_JSON_PREFIX: &str = "\u{0000}json:";
const LOCAL_POLICY_PREFIX: &str = "gateway.local_policy.v1:";

const SESSION_COLUMNS: &[&str] = &[
    "id",
    "parent_session_id",
    "started_at",
    "source",
    "session_key",
    "model",
    "model_config",
    "cwd",
    "title",
    "ended_at",
    "end_reason",
    "last_activity_at",
    "hidden",
    "archived",
    "transcript_revision",
];

struct HermesSchema {
    sessions: HashSet<String>,
    messages: HashSet<String>,
    has_state_meta: bool,
}

#[derive(Clone)]
struct HermesSessionRow {
    id: String,
    started_at: f64,
    source: Option<String>,
    session_key: Option<String>,
    model_config: Option<String>,
    ended_at: Option<f64>,
    end_reason: Option<String>,
    last_activity_at: Option<f64>,
    hidden: Option<i64>,
    archived: Option<i64>,
}

struct MessageIdentity {
    id: i64,
    session_id: String,
    role: String,
    timestamp: f64,
    active: i64,
    compacted: i64,
    display_order: Option<i64>,
    message_uid: Option<String>,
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

fn open_readonly(db_path: &str) -> Result<Connection, HistoryError> {
    let conn = Connection::open_with_flags(
        db_path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    conn.busy_timeout(Duration::from_millis(BUSY_TIMEOUT_MS))?;
    conn.pragma_update(None, "query_only", "ON")?;
    Ok(conn)
}

fn table_exists(conn: &Connection, table: &str) -> Result<bool, rusqlite::Error> {
    let mut stmt = conn.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1")?;
    stmt.exists([table])
}

fn table_columns(conn: &Connection, table: &str) -> Result<HashSet<String>, rusqlite::Error> {
    let mut stmt = conn.prepare(&format!("PRAGMA table_info({table})"))?;
    let mut rows = stmt.query([])?;
    let mut cols = HashSet::new();
    while let Some(row) = rows.next()? {
        if let Ok(name) = row.get::<_, String>(1) {
            cols.insert(name);
        }
    }
    Ok(cols)
}

fn probe_schema(conn: &Connection) -> Result<Option<HermesSchema>, rusqlite::Error> {
    let sessions = table_columns(conn, "sessions")?;
    let messages = table_columns(conn, "messages")?;
    let required = ["id", "parent_session_id", "started_at"]
        .iter()
        .all(|col| sessions.contains(*col))
        && ["id", "session_id", "role", "content", "timestamp"]
            .iter()
            .all(|col| messages.contains(*col));
    if !required {
        return Ok(None);
    }
    let has_state_meta = table_exists(conn, "state_meta")?;
    Ok(Some(HermesSchema {
        sessions,
        messages,
        has_state_meta,
    }))
}

fn session_select(schema: &HermesSchema) -> String {
    SESSION_COLUMNS
        .iter()
        .map(|col| {
            if schema.sessions.contains(*col) {
                (*col).to_string()
            } else {
                format!("NULL AS {col}")
            }
        })
        .collect::<Vec<_>>()
        .join(", ")
}

fn value_as_opt_f64(val: rusqlite::types::ValueRef<'_>) -> Option<f64> {
    match val {
        rusqlite::types::ValueRef::Integer(i) => Some(i as f64),
        rusqlite::types::ValueRef::Real(f) => Some(f),
        _ => None,
    }
}

fn value_as_opt_i64(val: rusqlite::types::ValueRef<'_>) -> Option<i64> {
    match val {
        rusqlite::types::ValueRef::Integer(i) => Some(i),
        rusqlite::types::ValueRef::Real(f) => Some(f as i64),
        _ => None,
    }
}

fn row_to_session(row: &rusqlite::Row<'_>) -> Result<HermesSessionRow, rusqlite::Error> {
    Ok(HermesSessionRow {
        id: row.get::<_, String>(0)?,
        started_at: value_as_opt_f64(row.get_ref(2)?).unwrap_or(0.0),
        source: row.get::<_, Option<String>>(3)?,
        session_key: row.get::<_, Option<String>>(4)?,
        model_config: row.get::<_, Option<String>>(6)?,
        ended_at: value_as_opt_f64(row.get_ref(9)?),
        end_reason: row.get::<_, Option<String>>(10)?,
        last_activity_at: value_as_opt_f64(row.get_ref(11)?),
        hidden: value_as_opt_i64(row.get_ref(12)?),
        archived: value_as_opt_i64(row.get_ref(13)?),
    })
}

fn is_reset_end_reason(reason: Option<&str>) -> bool {
    matches!(
        reason,
        Some(
            "session_reset"
                | "session_switch"
                | "idle"
                | "daily"
                | "suspended"
                | "resume_pending_expired"
        )
    )
}

fn is_continuation(child: &HermesSessionRow, parent: &HermesSessionRow) -> bool {
    let config = child
        .model_config
        .as_deref()
        .and_then(|s| serde_json::from_str::<Value>(s).ok())
        .and_then(|v| v.as_object().cloned());
    let present = |key: &str| {
        config
            .as_ref()
            .and_then(|m| m.get(key))
            .is_some_and(|v| !v.is_null())
    };
    let branched_from = present("_branched_from");
    let reset_from = present("_reset_from");
    let delegate_from = present("_delegate_from");
    let is_reset_child = reset_from
        || (is_reset_end_reason(parent.end_reason.as_deref())
            && child.session_key.as_deref().is_some_and(|k| !k.is_empty())
            && child.session_key == parent.session_key);
    parent.end_reason.as_deref() == Some("compression")
        && !branched_from
        && !delegate_from
        && !is_reset_child
        && child.source.as_deref() != Some("tool")
}

fn continuation_rank(row: &HermesSessionRow) -> u8 {
    if row.end_reason.as_deref() == Some("compression") {
        0
    } else if row.ended_at.is_none() {
        1
    } else {
        2
    }
}

fn compare_continuations(left: &HermesSessionRow, right: &HermesSessionRow) -> std::cmp::Ordering {
    let activity = |r: &HermesSessionRow| r.last_activity_at.unwrap_or(0.0).max(r.started_at);
    continuation_rank(left)
        .cmp(&continuation_rank(right))
        .then_with(|| {
            activity(right)
                .partial_cmp(&activity(left))
                .unwrap_or(std::cmp::Ordering::Equal)
        })
        .then_with(|| {
            right
                .started_at
                .partial_cmp(&left.started_at)
                .unwrap_or(std::cmp::Ordering::Equal)
        })
        .then_with(|| right.id.cmp(&left.id))
}

fn parse_receipt_lineage(value: &str) -> Option<Vec<String>> {
    let parsed: Value = serde_json::from_str(value).ok()?;
    let obj = parsed.as_object()?;
    let _owner = obj.get("session_id")?.as_str()?;
    let lineage = obj.get("lineage")?.as_array()?;
    let mut ids = Vec::with_capacity(lineage.len());
    for item in lineage {
        ids.push(item.as_str()?.to_string());
    }
    Some(ids)
}

fn read_conversation(
    conn: &Connection,
    schema: &HermesSchema,
    id: &str,
) -> Result<Option<Vec<HermesSessionRow>>, rusqlite::Error> {
    let select = session_select(schema);
    let mut by_id = conn.prepare(&format!("SELECT {select} FROM sessions WHERE id = ?1"))?;
    let mut by_parent = conn.prepare(&format!(
        "SELECT {select} FROM sessions WHERE parent_session_id = ?1"
    ))?;

    let mut fetch_row = |sid: &str| -> Result<Option<HermesSessionRow>, rusqlite::Error> {
        let mut rows = by_id.query([sid])?;
        if let Some(row) = rows.next()? {
            Ok(Some(row_to_session(row)?))
        } else {
            Ok(None)
        }
    };

    let mut start = id.to_string();
    if schema.has_state_meta {
        let key = format!("{LOCAL_POLICY_PREFIX}{id}");
        let mut stmt = conn.prepare("SELECT value FROM state_meta WHERE key = ?1")?;
        let mut rows = stmt.query([key])?;
        if let Some(row) = rows.next()?
            && let Ok(val) = row.get::<_, String>(0)
            && let Some(lineage) = parse_receipt_lineage(&val)
            && lineage.len() > 1
        {
            let mut last_start = lineage[0].clone();
            for idx in 1..lineage.len() {
                if let Some(prev) = fetch_row(&lineage[idx - 1])?
                    && prev.end_reason.as_deref() == Some("session_reset")
                {
                    last_start = lineage[idx].clone();
                }
            }
            start = last_start;
        }
    }

    let Some(head) = fetch_row(&start)? else {
        return Ok(None);
    };
    if head.hidden.unwrap_or(0) != 0 || head.archived.unwrap_or(0) != 0 {
        return Ok(None);
    }

    let mut chain = vec![head.clone()];
    let mut seen = HashSet::new();
    seen.insert(head.id.clone());
    let mut current = head;
    while current.end_reason.as_deref() == Some("compression") {
        let mut rows = by_parent.query([&current.id])?;
        let mut children = Vec::new();
        while let Some(row) = rows.next()? {
            let child = row_to_session(row)?;
            if is_continuation(&child, &current) {
                children.push(child);
            }
        }
        children.sort_by(compare_continuations);
        let Some(next) = children.into_iter().next() else {
            break;
        };
        if !seen.insert(next.id.clone()) {
            break;
        }
        chain.push(next.clone());
        current = next;
    }
    Ok(Some(chain))
}

fn read_message_identities(
    conn: &Connection,
    schema: &HermesSchema,
    segments: &[HermesSessionRow],
) -> Result<Vec<MessageIdentity>, rusqlite::Error> {
    let has = |col: &str| schema.messages.contains(col);
    let model_only = if has("display_metadata") {
        "AND (m.display_metadata IS NULL OR instr(m.display_metadata, 'model_only') = 0 OR COALESCE(json_extract(CASE WHEN json_valid(m.display_metadata) THEN m.display_metadata ELSE '{}' END, '$.model_only'), 0) = 0)"
    } else {
        ""
    };
    let sql = format!(
        "SELECT m.id, m.session_id, m.role, m.timestamp, {}, {}, {}, {} \
         FROM messages m \
         WHERE m.session_id = ?1 AND m.role IN ('user', 'assistant', 'tool') {model_only} \
         ORDER BY m.id",
        if has("active") {
            "m.active"
        } else {
            "1 AS active"
        },
        if has("compacted") {
            "m.compacted"
        } else {
            "0 AS compacted"
        },
        if has("display_order") {
            "m.display_order"
        } else {
            "NULL AS display_order"
        },
        if has("message_uid") {
            "m.message_uid"
        } else {
            "NULL AS message_uid"
        }
    );
    let mut stmt = conn.prepare(&sql)?;
    let mut out = Vec::new();
    for segment in segments {
        let mut rows = stmt.query([&segment.id])?;
        while let Some(row) = rows.next()? {
            out.push(MessageIdentity {
                id: row.get::<_, i64>(0)?,
                session_id: row.get::<_, String>(1)?,
                role: row.get::<_, String>(2)?,
                timestamp: value_as_opt_f64(row.get_ref(3)?).unwrap_or(0.0),
                active: value_as_opt_i64(row.get_ref(4)?).unwrap_or(1),
                compacted: value_as_opt_i64(row.get_ref(5)?).unwrap_or(0),
                display_order: value_as_opt_i64(row.get_ref(6)?),
                message_uid: row.get::<_, Option<String>>(7)?,
            });
        }
    }
    Ok(out)
}

fn shown_copy(current: Option<MessageIdentity>, next: MessageIdentity) -> MessageIdentity {
    let Some(cur) = current else {
        return next;
    };
    if cur.role == "tool"
        && cur.active == 0
        && cur.compacted == 1
        && next.active == 1
        && next.display_order.unwrap_or(0) > cur.display_order.unwrap_or(0)
    {
        return cur;
    }
    if next.active >= cur.active { next } else { cur }
}

fn displayed_messages(identities: Vec<MessageIdentity>) -> Vec<MessageIdentity> {
    struct Group {
        shown: Option<MessageIdentity>,
        newest_removed: bool,
    }
    let mut groups: Vec<Group> = Vec::new();
    let mut group_of: HashMap<String, usize> = HashMap::new();
    for row in identities {
        let removed = row.active == 0 && row.compacted == 0;
        let mut keys = Vec::new();
        if let Some(order) = row.display_order {
            keys.push(format!("slot:{}:{order}", row.session_id));
        }
        if let Some(uid) = row.message_uid.as_deref()
            && !uid.is_empty()
        {
            keys.push(format!("uid:{uid}"));
        }
        if keys.is_empty() {
            keys.push(format!(
                "copy:{}:{}",
                row.role,
                js_number_string(row.timestamp)
            ));
        }
        let index = match keys.iter().find_map(|k| group_of.get(k).copied()) {
            Some(idx) => idx,
            None => {
                let idx = groups.len();
                groups.push(Group {
                    shown: None,
                    newest_removed: false,
                });
                idx
            }
        };
        for key in keys {
            group_of.insert(key, index);
        }
        let group = &mut groups[index];
        group.newest_removed = removed;
        if !removed {
            let prev = group.shown.take();
            group.shown = Some(shown_copy(prev, row));
        }
    }
    groups
        .into_iter()
        .filter_map(|g| if !g.newest_removed { g.shown } else { None })
        .collect()
}

fn js_number_string(n: f64) -> String {
    if n.fract() == 0.0 && n.abs() < 1e20 {
        format!("{n:.0}")
    } else {
        n.to_string()
    }
}

fn slice_utf16_limit(s: &str, limit: usize) -> &str {
    let mut units = 0usize;
    for (byte_idx, ch) in s.char_indices() {
        let ch_units = ch.len_utf16();
        if units + ch_units > limit {
            return &s[..byte_idx];
        }
        units += ch_units;
    }
    s
}

fn bounded(s: &str) -> String {
    slice_utf16_limit(s, BLOCK_TEXT_LIMIT).to_string()
}

fn decoded_content(row: &MessageRow) -> Value {
    let Some(content) = row.content.as_deref() else {
        return Value::Null;
    };
    if let Some(rest) = content.strip_prefix(CONTENT_JSON_PREFIX)
        && let Ok(parsed) = serde_json::from_str::<Value>(rest)
    {
        return parsed;
    }
    Value::String(content.to_string())
}

fn text_parts(content: &Value) -> Vec<String> {
    let slice: Vec<&Value> = match content {
        Value::Array(arr) => arr.iter().collect(),
        other => vec![other],
    };
    let mut out = Vec::new();
    for part in slice {
        if let Some(obj) = part.as_object()
            && obj.get("type").and_then(Value::as_str) == Some("image_url")
        {
            out.push("[image]".to_string());
            continue;
        }
        let text = match part {
            Value::String(s) => Some(s.as_str()),
            Value::Object(obj) if obj.get("type").and_then(Value::as_str) == Some("text") => {
                obj.get("text").and_then(Value::as_str)
            }
            _ => None,
        };
        if let Some(t) = text
            && !t.trim().is_empty()
        {
            out.push(bounded(t));
        }
    }
    out
}

fn tool_call_blocks(tool_calls: Option<&str>) -> Vec<Value> {
    let Some(raw) = tool_calls else {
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
            Some(Value::String(s)) => match serde_json::from_str::<Value>(s) {
                Ok(Value::Object(map)) => Some(Value::Object(map)),
                _ => Some(Value::String(s.clone())),
            },
            Some(other) => Some(other.clone()),
            None => None,
        };
        let mut block = Map::new();
        block.insert("type".into(), Value::String("tool-call".into()));
        block.insert("name".into(), Value::String(name.into()));
        if let Some(val) = input {
            block.insert("input".into(), val);
        }
        if let Some(call_id) = record.get("id").and_then(Value::as_str) {
            block.insert("callId".into(), Value::String(call_id.into()));
        }
        blocks.push(Value::Object(block));
    }
    blocks
}

fn number_value(n: f64) -> Value {
    if n.fract() == 0.0 && n >= (i64::MIN as f64) && n <= (i64::MAX as f64) {
        Value::Number((n as i64).into())
    } else {
        serde_json::Number::from_f64(n)
            .map(Value::Number)
            .unwrap_or(Value::Null)
    }
}

fn hermes_chat_messages(row: &MessageRow) -> Vec<Value> {
    let base_id = format!("{}:{}", row.session_id, row.id);
    let ts = number_value(row.timestamp * 1000.0);
    let content = decoded_content(row);
    if row.role == "tool" {
        let output = bounded(&match &content {
            Value::Array(_) => text_parts(&content).join("\n"),
            Value::String(s) => s.clone(),
            Value::Null => serde_json::to_string("").unwrap_or_default(),
            other => serde_json::to_string(other).unwrap_or_default(),
        });
        let mut block = Map::new();
        block.insert("type".into(), Value::String("tool-result".into()));
        block.insert("output".into(), Value::String(output));
        if let Some(call_id) = row.tool_call_id.as_deref()
            && !call_id.is_empty()
        {
            block.insert("callId".into(), Value::String(call_id.into()));
        }
        return vec![json!({
            "id": base_id,
            "timestamp": ts,
            "role": "tool",
            "blocks": [Value::Object(block)],
            "source": "transcript",
        })];
    }
    if row.role != "user" && row.role != "assistant" {
        return Vec::new();
    }
    let text_blocks: Vec<Value> = text_parts(&content)
        .into_iter()
        .map(|text| json!({ "type": "text", "text": text }))
        .collect();
    let calls = if row.role == "assistant" {
        tool_call_blocks(row.tool_calls.as_deref())
    } else {
        Vec::new()
    };
    let has_reasoning = row.reasoning.as_deref().is_some_and(|r| !r.trim().is_empty());
    let parts = usize::from(has_reasoning) + usize::from(!text_blocks.is_empty()) + calls.len();
    let msg_id = |suffix: &str| {
        if parts > 1 {
            format!("{base_id}:{suffix}")
        } else {
            base_id.clone()
        }
    };

    let mut messages = Vec::new();
    if row.role == "assistant"
        && let Some(reasoning) = row.reasoning.as_deref()
        && !reasoning.trim().is_empty()
    {
        messages.push(json!({
            "id": msg_id("reasoning"),
            "timestamp": ts,
            "role": "reasoning",
            "blocks": [{ "type": "text", "text": bounded(reasoning) }],
            "source": "transcript",
        }));
    }
    if !text_blocks.is_empty() {
        messages.push(json!({
            "id": msg_id("text"),
            "timestamp": ts,
            "role": row.role,
            "blocks": text_blocks,
            "source": "transcript",
        }));
    }
    for (idx, call) in calls.into_iter().enumerate() {
        messages.push(json!({
            "id": msg_id(&format!("call:{idx}")),
            "timestamp": ts,
            "role": "assistant",
            "blocks": [call],
            "source": "transcript",
        }));
    }
    messages
}

fn body_columns(schema: &HermesSchema) -> String {
    let has = |col: &str| schema.messages.contains(col);
    let multimodal = "substr(CAST(m.content AS BLOB), 1, 6) = x'006a736f6e3a'";
    let parts = "CAST(substr(CAST(m.content AS BLOB), 7) AS TEXT)";
    let multimodal_content = format!(
        "char(0) || 'json:' || (SELECT json_group_array(CASE WHEN p.type = 'object' AND json_extract(p.value, '$.type') = 'image_url' THEN json_object('type', 'image_url') ELSE p.value END ORDER BY p.key) FROM json_each({parts}) p)"
    );
    let multimodal_array = format!(
        "CASE WHEN {multimodal} AND json_valid({parts}) THEN json_type({parts}) = 'array' ELSE 0 END"
    );
    let mut reasoning_cols = Vec::new();
    if has("reasoning_content") {
        reasoning_cols.push("m.reasoning_content");
    }
    if has("reasoning") {
        reasoning_cols.push("m.reasoning");
    }
    let reasoning_col = match reasoning_cols.len() {
        0 => "NULL".to_string(),
        1 => format!("substr({}, 1, {BLOCK_TEXT_LIMIT})", reasoning_cols[0]),
        _ => format!(
            "substr(COALESCE({}, {}), 1, {BLOCK_TEXT_LIMIT})",
            reasoning_cols[0], reasoning_cols[1]
        ),
    };
    let tool_calls_col = if has("tool_calls") {
        "m.tool_calls"
    } else {
        "NULL AS tool_calls"
    };
    let tool_call_id_col = if has("tool_call_id") {
        "m.tool_call_id"
    } else {
        "NULL AS tool_call_id"
    };
    format!(
        "m.id, m.session_id, m.role, m.timestamp, \
         CASE WHEN {multimodal_array} THEN {multimodal_content} ELSE substr(m.content, 1, {BLOCK_TEXT_LIMIT}) END AS content, \
         {tool_calls_col}, {tool_call_id_col}, {reasoning_col} AS reasoning"
    )
}

pub fn read_hermes_history(
    db_path: &str,
    session_id: &str,
) -> Result<Option<Vec<Value>>, HistoryError> {
    let conn = open_readonly(db_path)?;
    let Some(schema) = probe_schema(&conn)? else {
        return Ok(None);
    };
    let Some(segments) = read_conversation(&conn, &schema, session_id)? else {
        return Ok(None);
    };
    let mut newest_first = displayed_messages(read_message_identities(&conn, &schema, &segments)?);
    newest_first.reverse();

    let cols = body_columns(&schema);
    let mut collected_rows: Vec<Vec<Value>> = Vec::new();
    let mut size = 0usize;
    let mut budget_hit = false;

    for batch in newest_first.chunks(BODY_BATCH) {
        let placeholders = (1..=batch.len())
            .map(|i| format!("?{i}"))
            .collect::<Vec<_>>()
            .join(",");
        let sql = format!("SELECT {cols} FROM messages m WHERE m.id IN ({placeholders})");
        let mut stmt = conn.prepare(&sql)?;
        let mut rows = stmt.query(params_from_iter(batch.iter().map(|r| r.id)))?;
        let mut by_id: HashMap<i64, MessageRow> = HashMap::new();
        while let Some(row) = rows.next()? {
            let id = row.get::<_, i64>(0)?;
            by_id.insert(
                id,
                MessageRow {
                    id,
                    session_id: row.get::<_, String>(1)?,
                    role: row.get::<_, String>(2)?,
                    timestamp: value_as_opt_f64(row.get_ref(3)?).unwrap_or(0.0),
                    content: row.get::<_, Option<String>>(4)?,
                    tool_calls: row.get::<_, Option<String>>(5)?,
                    tool_call_id: row.get::<_, Option<String>>(6)?,
                    reasoning: row.get::<_, Option<String>>(7)?,
                },
            );
        }
        for identity in batch {
            let Some(body) = by_id.get(&identity.id) else {
                continue;
            };
            let messages = hermes_chat_messages(body);
            for msg in &messages {
                size += serde_json::to_string(msg)?.len();
            }
            if size > TRANSCRIPT_BYTES && !collected_rows.is_empty() {
                budget_hit = true;
                break;
            }
            collected_rows.push(messages);
        }
        if budget_hit {
            break;
        }
    }

    collected_rows.reverse();
    Ok(Some(collected_rows.into_iter().flatten().collect()))
}

pub fn has_hermes_session(db_path: &str, session_id: &str) -> Result<bool, HistoryError> {
    let conn = open_readonly(db_path)?;
    if probe_schema(&conn)?.is_none() {
        return Ok(false);
    }
    let mut stmt = conn.prepare("SELECT 1 FROM sessions WHERE id = ?1")?;
    Ok(stmt.exists([session_id])?)
}
