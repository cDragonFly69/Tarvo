use crate::HistoryError;
use rusqlite::{Connection, OpenFlags};
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use std::{collections::HashMap, time::Duration};

const BUSY_TIMEOUT_MS: u64 = 1_500;
const OPENCODE_TRANSCRIPT_MAX_ROW_BYTES: usize = 2 * 1024 * 1024;
const OPENCODE_TRANSCRIPT_MAX_WINDOW: i64 = 2400;
const MAX_PAGE_BYTES: usize = 16 * 1024 * 1024;
const MAX_SCAN_ROWS: usize = 10_000;
const PART_ID_BATCH: usize = 100;
const MESSAGE_IDS_PER_QUERY: usize = 500;
const JS_MAX_SAFE_INTEGER: i64 = 9_007_199_254_740_991;
const HISTORY_ITEM_TOO_LARGE_TEXT: &str = "This part of the chat was too large to show.";
const HISTORY_ITEM_TOO_LARGE_PRESENTATION: &str = "history-item-too-large";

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

fn column_exists(conn: &Connection, table: &str, column: &str) -> Result<bool, rusqlite::Error> {
    let mut stmt = conn.prepare(&format!("PRAGMA table_info({table})"))?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        if let Ok(name) = row.get::<_, String>(1)
            && name == column
        {
            return Ok(true);
        }
    }
    Ok(false)
}

fn extract_string(value: Option<&Value>) -> Option<String> {
    value
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn parse_json_object(raw: &str) -> Option<Map<String, Value>> {
    match serde_json::from_str::<Value>(raw).ok()? {
        Value::Object(map) => Some(map),
        _ => None,
    }
}

fn clamp_page_limit(limit: Option<i64>) -> i64 {
    match limit {
        Some(n) => n.clamp(1, OPENCODE_TRANSCRIPT_MAX_WINDOW),
        None => 300,
    }
}

fn value_as_opt_i64(val: rusqlite::types::ValueRef<'_>) -> Option<i64> {
    match val {
        rusqlite::types::ValueRef::Integer(i) => Some(i),
        rusqlite::types::ValueRef::Real(f) => Some(f as i64),
        _ => None,
    }
}

fn value_as_opt_f64(val: rusqlite::types::ValueRef<'_>) -> Option<f64> {
    match val {
        rusqlite::types::ValueRef::Integer(i) => Some(i as f64),
        rusqlite::types::ValueRef::Real(f) => Some(f),
        _ => None,
    }
}

fn num_json(n: f64) -> Value {
    if !n.is_finite() {
        return Value::Null;
    }
    if n.fract() == 0.0 && n >= (i64::MIN as f64) && n <= (i64::MAX as f64) {
        Value::Number((n as i64).into())
    } else {
        serde_json::Number::from_f64(n)
            .map(Value::Number)
            .unwrap_or(Value::Null)
    }
}

// ---------------------------------------------------------------------------
// OpenCode shared part-to-block decoding (matches transcript-opencode-part-blocks.ts)
// ---------------------------------------------------------------------------

struct PartRow {
    time_updated: i64,
    data: Option<String>,
}

fn file_url_to_path(url: &str) -> Option<String> {
    let rest = url.strip_prefix("file://")?;
    let path_part = if let Some(after_localhost) = rest.strip_prefix("localhost/") {
        format!("/{after_localhost}")
    } else if rest.starts_with('/') {
        rest.to_string()
    } else {
        return None;
    };
    percent_decode(&path_part)
}

fn percent_decode(input: &str) -> Option<String> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if i + 2 >= bytes.len() {
                return None;
            }
            let hi = (bytes[i + 1] as char).to_digit(16)?;
            let lo = (bytes[i + 2] as char).to_digit(16)?;
            out.push(((hi << 4) | lo) as u8);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

fn opencode_file_block(part: &Map<String, Value>) -> Option<Value> {
    let mime = extract_string(part.get("mime"))?;
    if !mime.starts_with("image/") {
        return None;
    }
    let url = extract_string(part.get("url"))?;
    let alt = extract_string(part.get("filename"));
    let mut block = Map::new();
    block.insert("type".into(), Value::String("image-ref".into()));
    if url.starts_with("data:") || url.starts_with("http://") || url.starts_with("https://") {
        block.insert("url".into(), Value::String(url));
    } else if url.starts_with("file://") {
        if let Some(path) = file_url_to_path(&url) {
            block.insert("path".into(), Value::String(path));
        } else {
            block.insert("url".into(), Value::String(url));
        }
    } else {
        block.insert("path".into(), Value::String(url));
    }
    if let Some(alt_text) = alt {
        block.insert("alt".into(), Value::String(alt_text));
    }
    Some(Value::Object(block))
}

fn opencode_tool_blocks(part: &Map<String, Value>) -> Vec<Value> {
    let name = extract_string(part.get("tool")).unwrap_or_else(|| "tool".to_string());
    let state = part.get("state").and_then(Value::as_object);
    let call_id = extract_string(part.get("callID")).or_else(|| extract_string(part.get("id")));
    let status = state.and_then(|s| s.get("status")).and_then(Value::as_str);
    let lifecycle = match status {
        Some("completed") => "completed",
        Some("error") => "failed",
        _ => "running",
    };
    let mut call_block = Map::new();
    call_block.insert("type".into(), Value::String("tool-call".into()));
    call_block.insert("name".into(), Value::String(name));
    if let Some(ref cid) = call_id {
        call_block.insert("callId".into(), Value::String(cid.clone()));
    }
    call_block.insert("state".into(), Value::String(lifecycle.into()));
    if let Some(input) = state.and_then(|s| s.get("input")) {
        call_block.insert("input".into(), input.clone());
    }
    let mut blocks = vec![Value::Object(call_block)];
    let Some(state_obj) = state else {
        return blocks;
    };
    let output = state_obj.get("output");
    let error = state_obj.get("error").filter(|v| !v.is_null());
    let has_string_output = output.is_some_and(Value::is_string);
    if !has_string_output && error.is_none() {
        return blocks;
    }
    let out_str = if let Some(s) = output.and_then(Value::as_str) {
        s.to_string()
    } else if let Some(err) = error {
        if let Some(s) = err.as_str() {
            s.to_string()
        } else {
            serde_json::to_string(err).unwrap_or_default()
        }
    } else {
        String::new()
    };
    let mut result_block = Map::new();
    result_block.insert("type".into(), Value::String("tool-result".into()));
    if let Some(cid) = call_id {
        result_block.insert("callId".into(), Value::String(cid));
    }
    result_block.insert("output".into(), Value::String(out_str));
    if error.is_some() {
        result_block.insert("isError".into(), Value::Bool(true));
    }
    blocks.push(Value::Object(result_block));
    blocks
}

fn opencode_messages(
    id: &str,
    role: &str,
    timestamp: Value,
    part_rows: &[PartRow],
    additional_blocks: Vec<Value>,
) -> Vec<Value> {
    let mut blocks: Vec<Value> = Vec::new();
    let mut reasoning: Vec<Value> = Vec::new();
    let mut notices: Vec<Value> = Vec::new();

    for part_row in part_rows {
        let Some(raw) = part_row.data.as_deref() else {
            notices.push(json!({
                "type": "text",
                "text": HISTORY_ITEM_TOO_LARGE_TEXT,
                "presentation": HISTORY_ITEM_TOO_LARGE_PRESENTATION,
            }));
            continue;
        };
        let Some(part) = parse_json_object(raw) else {
            continue;
        };
        match part.get("type").and_then(Value::as_str) {
            Some("text") => {
                if part.get("synthetic") == Some(&Value::Bool(true)) {
                    continue;
                }
                if let Some(text) = extract_string(part.get("text")) {
                    blocks.push(json!({ "type": "text", "text": text }));
                }
            }
            Some("reasoning") => {
                if let Some(text) = extract_string(part.get("text")) {
                    reasoning.push(json!({ "type": "text", "text": text }));
                }
            }
            Some("tool") => {
                blocks.extend(opencode_tool_blocks(&part));
            }
            Some("patch") => {
                let files: Vec<Value> = part
                    .get("files")
                    .and_then(Value::as_array)
                    .map(|arr| {
                        arr.iter()
                            .filter_map(Value::as_str)
                            .map(|s| Value::String(s.to_string()))
                            .collect()
                    })
                    .unwrap_or_default();
                blocks.push(json!({
                    "type": "tool-call",
                    "name": "patch",
                    "state": "completed",
                    "input": {
                        "hash": extract_string(part.get("hash")),
                        "files": files,
                    }
                }));
            }
            Some("file") => {
                if let Some(block) = opencode_file_block(&part) {
                    blocks.push(block);
                }
            }
            _ => {}
        }
    }
    blocks.extend(additional_blocks);

    let mut messages = Vec::new();
    if !reasoning.is_empty() {
        let msg_id = if !blocks.is_empty() || !notices.is_empty() {
            format!("{id}:reasoning")
        } else {
            id.to_string()
        };
        messages.push(json!({
            "id": msg_id,
            "role": "reasoning",
            "timestamp": timestamp,
            "blocks": reasoning,
            "source": "transcript",
        }));
    }
    if !blocks.is_empty() {
        messages.push(json!({
            "id": id,
            "role": role,
            "timestamp": timestamp,
            "blocks": blocks,
            "source": "transcript",
        }));
    }
    if !notices.is_empty() {
        let msg_id = if !messages.is_empty() {
            format!("{id}:omission")
        } else {
            id.to_string()
        };
        messages.push(json!({
            "id": msg_id,
            "role": "system",
            "timestamp": timestamp,
            "blocks": notices,
            "source": "transcript",
        }));
    }
    messages
}

// ---------------------------------------------------------------------------
// OpenCode v2 (session_v2 / session_message / session_part)
// ---------------------------------------------------------------------------

fn has_opencode2_session(conn: &Connection, session_id: &str) -> Result<bool, rusqlite::Error> {
    if !table_exists(conn, "session_v2")? || !table_exists(conn, "session_message")? {
        return Ok(false);
    }
    for col in [
        "id",
        "session_id",
        "type",
        "seq",
        "data",
        "time_created",
        "time_updated",
    ] {
        if !column_exists(conn, "session_message", col)? {
            return Ok(false);
        }
    }
    let mut stmt = conn.prepare("SELECT 1 FROM session_v2 WHERE id = ?1")?;
    stmt.exists([session_id])
}

fn has_session_parts(conn: &Connection) -> Result<bool, rusqlite::Error> {
    if !table_exists(conn, "session_part")? {
        return Ok(false);
    }
    for col in ["message_id", "session_id", "ordinal", "data", "time_updated"] {
        if !column_exists(conn, "session_part", col)? {
            return Ok(false);
        }
    }
    Ok(true)
}

fn read_opencode2_signal(
    conn: &Connection,
    session_id: &str,
) -> Result<Option<Value>, HistoryError> {
    if !has_opencode2_session(conn, session_id)? {
        return Ok(None);
    }
    let (count, latest, updated): (i64, i64, i64) = conn.query_row(
        "SELECT COUNT(*) AS count, COALESCE(MAX(seq), 0) AS latest, \
         COALESCE(MAX(time_updated), 0) AS updated FROM session_message WHERE session_id = ?1",
        [session_id],
        |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
    )?;
    let (part_count, part_updated): (i64, i64) = if has_session_parts(conn)? {
        conn.query_row(
            "SELECT COUNT(*) AS count, COALESCE(MAX(time_updated), 0) AS updated \
             FROM session_part WHERE session_id = ?1",
            [session_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?
    } else {
        (0, 0)
    };
    let cwd: Option<String> = if column_exists(conn, "session_v2", "directory")? {
        conn.query_row(
            "SELECT directory FROM session_v2 WHERE id = ?1",
            [session_id],
            |row| row.get::<_, Option<String>>(0),
        )
        .ok()
        .flatten()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
    } else {
        None
    };
    Ok(Some(json!({
        "cwd": cwd,
        "messageCount": count,
        "partCount": part_count,
        "maxMessageRowId": latest,
        "maxPartTimeUpdated": updated.max(part_updated),
    })))
}

struct V2Row {
    cursor: i64,
    id: String,
    row_type: String,
    time_created: f64,
    time_updated: i64,
    data: Option<String>,
}

fn attach_opencode2_session_parts(
    conn: &Connection,
    session_id: &str,
    rows: &mut [V2Row],
    session_parts_available: bool,
) -> Result<(), HistoryError> {
    if !session_parts_available {
        return Ok(());
    }
    let mut records: HashMap<String, Map<String, Value>> = HashMap::new();
    let mut ids: Vec<String> = Vec::new();
    for row in rows.iter() {
        if row.row_type != "assistant" {
            continue;
        }
        let Some(raw) = row.data.as_deref() else {
            continue;
        };
        if let Some(record) = parse_json_object(raw)
            && record
                .get("content")
                .and_then(Value::as_array)
                .is_some_and(Vec::is_empty)
            && !records.contains_key(&row.id)
        {
            ids.push(row.id.clone());
            records.insert(row.id.clone(), record);
        }
    }
    if ids.is_empty() {
        return Ok(());
    }
    let mut parts: HashMap<String, Option<Vec<Value>>> = HashMap::new();
    let mut sizes: HashMap<String, usize> = HashMap::new();
    for batch in ids.chunks(MESSAGE_IDS_PER_QUERY) {
        let placeholders = (0..batch.len())
            .map(|i| format!("?{}", i + 2))
            .collect::<Vec<_>>()
            .join(",");
        let sql = format!(
            "SELECT message_id, CASE WHEN length(CAST(data AS BLOB)) <= {OPENCODE_TRANSCRIPT_MAX_ROW_BYTES} THEN data ELSE NULL END AS data \
             FROM session_part WHERE session_id = ?1 AND message_id IN ({placeholders}) \
             ORDER BY message_id, ordinal"
        );
        let mut stmt = conn.prepare(&sql)?;
        let mut params: Vec<&dyn rusqlite::ToSql> = Vec::with_capacity(batch.len() + 1);
        params.push(&session_id);
        for id in batch {
            params.push(id);
        }
        let mut part_rows = stmt.query(params.as_slice())?;
        while let Some(prow) = part_rows.next()? {
            let msg_id: String = prow.get(0)?;
            if matches!(parts.get(&msg_id), Some(None)) {
                continue;
            }
            let data: Option<String> = prow.get(1)?;
            let size = sizes.get(&msg_id).copied().unwrap_or(0)
                + data.as_ref().map_or(0, String::len);
            sizes.insert(msg_id.clone(), size);
            let Some(raw) = data else {
                parts.insert(msg_id, None);
                continue;
            };
            if size > OPENCODE_TRANSCRIPT_MAX_ROW_BYTES {
                parts.insert(msg_id, None);
                continue;
            }
            if let Some(obj) = parse_json_object(&raw) {
                let entry = parts.entry(msg_id).or_insert_with(|| Some(Vec::new()));
                if let Some(list) = entry.as_mut() {
                    list.push(Value::Object(obj));
                }
            }
        }
    }
    for row in rows.iter_mut() {
        if let Some(record) = records.get(&row.id)
            && let Some(content_opt) = parts.get(&row.id)
        {
            row.data = match content_opt {
                None => None,
                Some(content) => {
                    let mut merged = record.clone();
                    merged.insert("content".into(), Value::Array(content.clone()));
                    Some(serde_json::to_string(&Value::Object(merged))?)
                }
            };
        }
    }
    Ok(())
}

fn sha256_hex(input: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(input.as_bytes());
    let digest = hasher.finalize();
    let mut out = String::with_capacity(64);
    for b in digest {
        use std::fmt::Write;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

fn v2_message_items(row: &V2Row, record: Option<&Map<String, Value>>) -> Result<Vec<Value>, HistoryError> {
    if row.row_type != "user" && row.row_type != "assistant" && row.row_type != "idle" {
        return Ok(Vec::new());
    }
    let ts = num_json(row.time_created);
    if row.data.is_none()
        || row
            .data
            .as_ref()
            .is_some_and(|d| d.len() > OPENCODE_TRANSCRIPT_MAX_ROW_BYTES)
    {
        let messages = opencode_messages(
            &format!("opencode:{}", row.id),
            "system",
            ts,
            &[PartRow {
                time_updated: row.time_updated,
                data: None,
            }],
            Vec::new(),
        );
        return Ok(messages
            .into_iter()
            .map(|mut msg| {
                if let Some(obj) = msg.as_object_mut() {
                    obj.insert("transcriptOffset".into(), json!(row.cursor));
                }
                json!({
                    "rowid": row.cursor,
                    "fingerprint": format!("{}:omitted", row.time_updated),
                    "message": msg,
                })
            })
            .collect());
    }
    let raw_data = row.data.as_deref().expect("checked");
    let Some(record) = record else {
        return Err(HistoryError::Invalid(
            "OpenCode transcript message contains invalid JSON".into(),
        ));
    };
    let mut content: Vec<Value> = match record.get("content") {
        Some(Value::Array(arr)) => arr.clone(),
        _ => match record.get("text").and_then(Value::as_str) {
            Some(text) => vec![json!({ "type": "text", "text": text })],
            None => Vec::new(),
        },
    };
    if row.row_type == "user"
        && let Some(files) = record.get("files").and_then(Value::as_array)
    {
        for file in files {
            let Some(att) = file.as_object() else {
                continue;
            };
            let url = if let Some(uri) = att.get("uri").and_then(Value::as_str) {
                Some(uri.to_string())
            } else if let (Some(data), Some(mime)) = (
                att.get("data").and_then(Value::as_str),
                att.get("mime").and_then(Value::as_str),
            ) {
                Some(format!("data:{mime};base64,{data}"))
            } else {
                None
            };
            if let Some(url_str) = url {
                let mut fobj = Map::new();
                fobj.insert("type".into(), Value::String("file".into()));
                fobj.insert("url".into(), Value::String(url_str));
                if let Some(mime) = att.get("mime") {
                    fobj.insert("mime".into(), mime.clone());
                }
                if let Some(name) = att.get("name") {
                    fobj.insert("filename".into(), name.clone());
                }
                content.push(Value::Object(fobj));
            }
        }
    }
    let mut parts: Vec<PartRow> = Vec::new();
    for val in content {
        let Some(item) = val.as_object() else {
            continue;
        };
        if item.get("type").and_then(Value::as_str) != Some("tool") {
            parts.push(PartRow {
                time_updated: row.time_updated,
                data: Some(serde_json::to_string(&val)?),
            });
            continue;
        }
        let state = item.get("state").and_then(Value::as_object);
        let output: Option<String> = state
            .and_then(|s| s.get("content"))
            .and_then(Value::as_array)
            .map(|arr| {
                arr.iter()
                    .filter_map(|v| v.as_object()?.get("text")?.as_str())
                    .collect::<Vec<_>>()
                    .join("\n")
            });
        let mut new_state = state.cloned().unwrap_or_default();
        if let Some(out_str) = output {
            new_state.insert("output".into(), Value::String(out_str));
        }
        let mut new_item = item.clone();
        if let Some(name) = item.get("name") {
            new_item.insert("tool".into(), name.clone());
        }
        new_item.insert("state".into(), Value::Object(new_state));
        parts.push(PartRow {
            time_updated: row.time_updated,
            data: Some(serde_json::to_string(&Value::Object(new_item))?),
        });
    }

    let mut extra_blocks = Vec::new();
    if let Some(msg) = record
        .get("error")
        .and_then(Value::as_object)
        .and_then(|e| e.get("message"))
        .and_then(Value::as_str)
    {
        extra_blocks.push(json!({ "type": "text", "text": msg }));
    }
    if row.row_type == "idle"
        && record.get("outcome").and_then(Value::as_str) == Some("interrupted")
    {
        extra_blocks.push(json!({ "type": "text", "text": "Conversation interrupted" }));
    }
    let role = if row.row_type == "idle" {
        "system"
    } else {
        row.row_type.as_str()
    };
    let mut messages = opencode_messages(
        &format!("opencode:{}", row.id),
        role,
        ts,
        &parts,
        extra_blocks,
    );
    messages.reverse();
    let fingerprint = format!("{}:{}", row.time_updated, sha256_hex(raw_data));
    Ok(messages
        .into_iter()
        .map(|mut msg| {
            if let Some(obj) = msg.as_object_mut() {
                obj.insert("transcriptOffset".into(), json!(row.cursor));
            }
            json!({
                "rowid": row.cursor,
                "fingerprint": fingerprint,
                "message": msg,
            })
        })
        .collect())
}

fn read_opencode2_page(
    conn: &Connection,
    session_id: &str,
    limit: i64,
    before_message_rowid: Option<i64>,
) -> Result<Option<Value>, HistoryError> {
    if !has_opencode2_session(conn, session_id)? {
        return Ok(None);
    }
    let limit = clamp_page_limit(Some(limit)) as usize;
    let session_parts_available = has_session_parts(conn)?;
    let mut stmt = conn.prepare(&format!(
        "SELECT seq AS cursor, id, type, time_created, time_updated, \
         CASE WHEN length(CAST(data AS BLOB)) <= {OPENCODE_TRANSCRIPT_MAX_ROW_BYTES} THEN data ELSE NULL END AS data \
         FROM session_message WHERE session_id = ?1 AND seq < ?2 ORDER BY seq DESC LIMIT ?3"
    ))?;
    let mut has_more_stmt =
        conn.prepare("SELECT 1 FROM session_message WHERE session_id = ?1 AND seq < ?2 LIMIT 1")?;

    let mut items: Vec<Value> = Vec::new();
    let mut fork_tip: Vec<Value> = Vec::new();
    let mut cursor = before_message_rowid.unwrap_or(JS_MAX_SAFE_INTEGER);
    let mut scanned_rows = 0usize;
    let mut bytes = 0usize;
    let mut page_bytes = 0usize;
    let mut has_more = false;

    while items.len() < limit {
        let batch_limit = (limit + 1).min(8) as i64;
        let mut raw_rows = stmt.query((session_id, cursor, batch_limit))?;
        let mut rows: Vec<V2Row> = Vec::new();
        while let Some(r) = raw_rows.next()? {
            let cur = value_as_opt_i64(r.get_ref(0)?).ok_or_else(|| {
                HistoryError::Invalid("OpenCode transcript cursor is invalid".into())
            })?;
            let id: String = r.get(1).map_err(|_| {
                HistoryError::Invalid("OpenCode transcript message is invalid".into())
            })?;
            let row_type: String = r.get(2).unwrap_or_default();
            let time_created = value_as_opt_f64(r.get_ref(3)?).ok_or_else(|| {
                HistoryError::Invalid("OpenCode transcript message is invalid".into())
            })?;
            let time_updated = value_as_opt_i64(r.get_ref(4)?).ok_or_else(|| {
                HistoryError::Invalid("OpenCode transcript message is invalid".into())
            })?;
            let data: Option<String> = r.get(5)?;
            rows.push(V2Row {
                cursor: cur,
                id,
                row_type,
                time_created,
                time_updated,
                data,
            });
        }
        attach_opencode2_session_parts(conn, session_id, &mut rows, session_parts_available)?;
        has_more = rows.len() == batch_limit as usize;
        if rows.is_empty() {
            break;
        }
        for row in &rows {
            bytes += row.id.len() + row.row_type.len() + row.data.as_ref().map_or(0, String::len);
            scanned_rows += 1;
            if scanned_rows > MAX_SCAN_ROWS || bytes > MAX_PAGE_BYTES {
                return Err(HistoryError::Invalid(
                    "OpenCode transcript page exceeds its read limit".into(),
                ));
            }
            let record = row.data.as_deref().and_then(parse_json_object);
            let outcome = record
                .as_ref()
                .and_then(|m| m.get("outcome"))
                .and_then(Value::as_str);
            fork_tip.push(json!({
                "id": format!("opencode:{}", row.id),
                "role": if row.row_type == "idle" { "terminal" } else { row.row_type.as_str() },
                "terminal": row.row_type == "idle" && matches!(outcome, Some("succeeded" | "interrupted" | "failed")),
            }));
            let mapped = v2_message_items(row, record.as_ref())?;
            cursor = row.cursor;
            for item in mapped {
                page_bytes += serde_json::to_string(&item)?.len();
                if page_bytes > MAX_PAGE_BYTES {
                    return Err(HistoryError::Invalid(
                        "OpenCode transcript page exceeds its read limit".into(),
                    ));
                }
                items.push(item);
            }
            if items.len() >= limit {
                has_more = has_more_stmt.exists((session_id, cursor))?;
                break;
            }
        }
        if !has_more {
            break;
        }
    }
    items.reverse();
    fork_tip.reverse();
    let before = if scanned_rows > 0 {
        Value::Number(cursor.into())
    } else {
        Value::Null
    };
    Ok(Some(json!({
        "items": items,
        "hasMore": has_more,
        "beforeMessageRowId": before,
        "forkTip": fork_tip,
    })))
}

// ---------------------------------------------------------------------------
// OpenCode v1 & ZCode (session / message / part)
// ---------------------------------------------------------------------------

fn v1_session_exists(conn: &Connection, session_id: &str) -> Result<bool, rusqlite::Error> {
    if !table_exists(conn, "session")? {
        return Ok(false);
    }
    let mut stmt = conn.prepare("SELECT 1 FROM session WHERE id = ?1")?;
    stmt.exists([session_id])
}

fn zcode_visible_filter(is_zcode: bool, col: &str) -> String {
    if is_zcode {
        format!(
            "AND COALESCE(json_extract({col}, '$.semantics.transcriptVisibility'), 'visible') != 'hidden'"
        )
    } else {
        String::new()
    }
}

fn zcode_transcript_order(
    conn: &Connection,
    is_zcode: bool,
    table: &str,
    alias: &str,
    direction: &str,
) -> Result<String, rusqlite::Error> {
    let sequenced = is_zcode && column_exists(conn, table, "sequence")?;
    let sequence = if sequenced {
        format!("{alias}.sequence IS NULL {direction}, {alias}.sequence {direction}, ")
    } else {
        String::new()
    };
    let tie_breaker = if table == "message" {
        if sequenced { "rowid" } else { "id" }
    } else if sequenced {
        "id"
    } else {
        "rowid"
    };
    Ok(format!(
        "{sequence}{alias}.time_created {direction}, {alias}.{tie_breaker} {direction}"
    ))
}

pub fn read_opencode_signal(
    db_path: &str,
    session_id: &str,
    agent: Option<&str>,
) -> Result<Option<Value>, HistoryError> {
    let conn = open_readonly(db_path)?;
    if let Some(v2) = read_opencode2_signal(&conn, session_id)? {
        return Ok(Some(v2));
    }
    if !v1_session_exists(&conn, session_id)? {
        return Ok(None);
    }
    let is_zcode = agent == Some("zcode");
    let visibility = zcode_visible_filter(is_zcode, "data");
    let (message_count, max_message_rowid, max_message_time_updated): (i64, i64, i64) = conn
        .query_row(
            &format!(
                "SELECT COUNT(*) AS message_count, COALESCE(MAX(rowid), 0) AS max_message_rowid, \
                 COALESCE(MAX(time_updated), 0) AS max_message_time_updated \
                 FROM message WHERE session_id = ?1 {visibility}"
            ),
            [session_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )?;
    let (part_count, max_part_time_updated): (i64, i64) = if is_zcode {
        conn.query_row(
            &format!(
                "SELECT COUNT(*) AS part_count, COALESCE(MAX(time_updated), 0) AS max_part_time_updated \
                 FROM part WHERE session_id = ?1 AND message_id IN (\
                   SELECT id FROM message WHERE session_id = ?2 {visibility}\
                 )"
            ),
            (session_id, session_id),
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?
    } else {
        conn.query_row(
            "SELECT COUNT(*) AS part_count, COALESCE(MAX(time_updated), 0) AS max_part_time_updated \
             FROM part WHERE session_id = ?1",
            [session_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?
    };
    let cwd: Option<String> = if column_exists(&conn, "session", "directory")? {
        conn.query_row(
            "SELECT directory FROM session WHERE id = ?1",
            [session_id],
            |row| row.get::<_, Option<String>>(0),
        )
        .ok()
        .flatten()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
    } else {
        None
    };
    Ok(Some(json!({
        "cwd": cwd,
        "messageCount": message_count,
        "partCount": part_count,
        "maxMessageRowId": max_message_rowid,
        "maxPartTimeUpdated": max_part_time_updated.max(if is_zcode { max_message_time_updated } else { 0 }),
    })))
}

struct V1MessageRow {
    message_rowid: i64,
    transcript_order: i64,
    id: String,
    time_created: f64,
    time_updated: i64,
    data: Option<String>,
}

pub fn read_opencode_page(
    db_path: &str,
    session_id: &str,
    limit: i64,
    before_message_rowid: Option<i64>,
    agent: Option<&str>,
) -> Result<Option<Value>, HistoryError> {
    let conn = open_readonly(db_path)?;
    if let Some(v2) = read_opencode2_page(&conn, session_id, limit, before_message_rowid)? {
        return Ok(Some(v2));
    }
    if !v1_session_exists(&conn, session_id)? {
        return Ok(None);
    }
    let limit = clamp_page_limit(Some(limit)) as usize;
    let is_zcode = agent == Some("zcode");
    let order_column = if is_zcode {
        "ordered.transcript_order"
    } else {
        "m.rowid"
    };
    if is_zcode
        && let Some(before) = before_message_rowid
    {
        let mut check =
            conn.prepare("SELECT 1 FROM message WHERE session_id = ?1 AND rowid = ?2")?;
        if !check.exists((session_id, before))? {
            return Err(HistoryError::Invalid(
                "Transcript pagination cursor was removed; reload the conversation".into(),
            ));
        }
    }
    let ordered = if is_zcode {
        let ord = zcode_transcript_order(&conn, true, "message", "m", "ASC")?;
        format!(
            "WITH ordered AS (SELECT m.rowid AS storage_rowid, ROW_NUMBER() OVER (ORDER BY {ord}) AS transcript_order FROM message m WHERE session_id = ?1) "
        )
    } else {
        String::new()
    };
    let visibility = zcode_visible_filter(is_zcode, "m.data");
    let select_sql = if is_zcode {
        format!(
            "{ordered}SELECT m.rowid AS message_rowid, {order_column} AS transcript_order, m.id, m.time_created, m.time_updated, \
             CASE WHEN length(CAST(m.data AS BLOB)) <= {OPENCODE_TRANSCRIPT_MAX_ROW_BYTES} THEN m.data ELSE NULL END AS data \
             FROM message m JOIN ordered ON ordered.storage_rowid = m.rowid \
             WHERE m.session_id = ?2 AND {order_column} < COALESCE((SELECT transcript_order FROM ordered WHERE storage_rowid = ?3), {JS_MAX_SAFE_INTEGER}) {visibility} \
             ORDER BY {order_column} DESC LIMIT ?4"
        )
    } else {
        format!(
            "SELECT m.rowid AS message_rowid, {order_column} AS transcript_order, m.id, m.time_created, m.time_updated, \
             CASE WHEN length(CAST(m.data AS BLOB)) <= {OPENCODE_TRANSCRIPT_MAX_ROW_BYTES} THEN m.data ELSE NULL END AS data \
             FROM message m \
             WHERE m.session_id = ?1 AND {order_column} < ?2 {visibility} \
             ORDER BY {order_column} DESC LIMIT ?3"
        )
    };
    let mut select = conn.prepare(&select_sql)?;
    let part_order = if is_zcode {
        zcode_transcript_order(&conn, true, "part", "p", "ASC")?
    } else {
        "rowid".to_string()
    };

    let mut collected: Vec<(i64, Value)> = Vec::new();
    let mut fork_tip: Vec<Value> = Vec::new();
    let mut scanned_rows = 0usize;
    let mut page_bytes = 0usize;
    let mut raw_budget_bytes = 0usize;
    let mut cursor = before_message_rowid;
    let mut has_more = false;

    loop {
        let mut rows: Vec<V1MessageRow> = Vec::new();
        let bound_cursor = cursor.unwrap_or(JS_MAX_SAFE_INTEGER);
        let query_limit = (limit + 1) as i64;
        let mut raw_rows = if is_zcode {
            select.query((session_id, session_id, bound_cursor, query_limit))?
        } else {
            select.query((session_id, bound_cursor, query_limit))?
        };
        while let Some(r) = raw_rows.next()? {
            let id: String = r.get(2)?;
            let data: Option<String> = r.get(5)?;
            raw_budget_bytes += id.len() + data.as_ref().map_or(0, String::len);
            if rows.len() >= MAX_SCAN_ROWS || raw_budget_bytes > MAX_PAGE_BYTES {
                return Err(HistoryError::Invalid(
                    "OpenCode transcript query exceeds its read limit".into(),
                ));
            }
            rows.push(V1MessageRow {
                message_rowid: r.get(0)?,
                transcript_order: r.get(1)?,
                id,
                time_created: value_as_opt_f64(r.get_ref(3)?).unwrap_or(f64::NAN),
                time_updated: value_as_opt_i64(r.get_ref(4)?).unwrap_or(0),
                data,
            });
        }
        scanned_rows += rows.len();
        if scanned_rows > MAX_SCAN_ROWS {
            return Err(HistoryError::Invalid(
                "OpenCode transcript page exceeds its scan limit".into(),
            ));
        }
        if rows.is_empty() {
            break;
        }
        has_more = rows.len() > limit;
        let selected = if has_more { &rows[..limit] } else { &rows[..] };
        cursor = Some(selected.last().expect("non-empty").message_rowid);
        let mapped = map_v1_message_rows(
            &conn,
            session_id,
            selected,
            &part_order,
            is_zcode,
            &mut raw_budget_bytes,
            &mut fork_tip,
        )?;
        let mapped_vals: Vec<Value> = mapped.iter().map(|(_, v)| v.clone()).collect();
        page_bytes += serde_json::to_string(&mapped_vals)?.len();
        if page_bytes > MAX_PAGE_BYTES {
            return Err(HistoryError::Invalid(
                "OpenCode transcript page exceeds its byte limit".into(),
            ));
        }
        collected.extend(mapped);
        if !has_more || collected.len() >= limit {
            break;
        }
    }

    let mut retained = limit.min(collected.len());
    while retained < collected.len() && collected[retained].0 == collected[retained - 1].0 {
        retained += 1;
    }
    let overshot = retained < collected.len();
    if overshot {
        collected.truncate(retained);
    }
    collected.reverse();
    fork_tip.reverse();
    let before = if overshot {
        Value::Number(collected[0].0.into())
    } else {
        cursor.map_or(Value::Null, |c| Value::Number(c.into()))
    };
    let items: Vec<Value> = collected.into_iter().map(|(_, v)| v).collect();
    Ok(Some(json!({
        "items": items,
        "forkTip": fork_tip,
        "hasMore": has_more || overshot,
        "beforeMessageRowId": before,
    })))
}

fn map_v1_message_rows(
    conn: &Connection,
    session_id: &str,
    rows: &[V1MessageRow],
    part_order: &str,
    is_zcode: bool,
    raw_budget_bytes: &mut usize,
    fork_tip: &mut Vec<Value>,
) -> Result<Vec<(i64, Value)>, HistoryError> {
    if rows.is_empty() {
        return Ok(Vec::new());
    }
    let mut parts_by_message: HashMap<String, Vec<PartRow>> = HashMap::new();
    let ids: Vec<&str> = rows.iter().map(|r| r.id.as_str()).collect();
    for batch in ids.chunks(PART_ID_BATCH) {
        let placeholders = (0..batch.len())
            .map(|i| format!("?{}", i + 2))
            .collect::<Vec<_>>()
            .join(", ");
        let sql = format!(
            "SELECT message_id, time_updated, CASE WHEN length(CAST(data AS BLOB)) <= {OPENCODE_TRANSCRIPT_MAX_ROW_BYTES} THEN data ELSE NULL END AS data \
             FROM part p WHERE session_id = ?1 AND message_id IN ({placeholders}) \
             ORDER BY {part_order} LIMIT 10001"
        );
        let mut stmt = conn.prepare(&sql)?;
        let mut params: Vec<&dyn rusqlite::ToSql> = Vec::with_capacity(batch.len() + 1);
        params.push(&session_id);
        for id in batch {
            params.push(id);
        }
        let mut part_rows_q = stmt.query(params.as_slice())?;
        let mut count = 0usize;
        while let Some(r) = part_rows_q.next()? {
            let msg_id: String = r.get(0)?;
            let time_updated = value_as_opt_i64(r.get_ref(1)?).unwrap_or(0);
            let data: Option<String> = r.get(2)?;
            *raw_budget_bytes += msg_id.len() + data.as_ref().map_or(0, String::len);
            if count >= MAX_SCAN_ROWS || *raw_budget_bytes > MAX_PAGE_BYTES {
                return Err(HistoryError::Invalid(
                    "OpenCode transcript query exceeds its read limit".into(),
                ));
            }
            count += 1;
            if count > MAX_SCAN_ROWS {
                return Err(HistoryError::Invalid(
                    "OpenCode transcript parts exceed their read limit".into(),
                ));
            }
            parts_by_message
                .entry(msg_id)
                .or_default()
                .push(PartRow {
                    time_updated,
                    data,
                });
        }
    }

    let mut out = Vec::new();
    for row in rows {
        let part_list = parts_by_message
            .get(&row.id)
            .map(Vec::as_slice)
            .unwrap_or(&[]);
        let record = row.data.as_deref().and_then(parse_json_object);
        let role_val = record
            .as_ref()
            .and_then(|r| r.get("role"))
            .and_then(Value::as_str);
        let time_completed = record
            .as_ref()
            .and_then(|r| r.get("time"))
            .and_then(Value::as_object)
            .and_then(|t| t.get("completed"))
            .is_some_and(Value::is_number);
        let finish = record
            .as_ref()
            .and_then(|r| r.get("finish"))
            .and_then(Value::as_str);
        fork_tip.push(json!({
            "id": row.id,
            "role": role_val.unwrap_or("undefined"),
            "terminal": role_val == Some("assistant") && time_completed && finish != Some("tool-calls"),
        }));
        let role = match extract_string(record.as_ref().and_then(|r| r.get("role"))).as_deref() {
            Some("user") => "user",
            Some("assistant") => "assistant",
            _ => "system",
        };
        let omitted_part = [PartRow {
            time_updated: row.time_updated,
            data: None,
        }];
        let effective_parts = if row.data.is_none() {
            &omitted_part[..]
        } else {
            part_list
        };
        let mut messages = opencode_messages(
            &row.id,
            role,
            num_json(row.time_created),
            effective_parts,
            Vec::new(),
        );
        messages.reverse();
        let max_part_updated = part_list
            .iter()
            .map(|p| p.time_updated)
            .max()
            .unwrap_or(0);
        let fingerprint = format!(
            "{}:{}:{}",
            row.time_updated,
            part_list.len(),
            max_part_updated
        );
        for mut msg in messages {
            if let Some(obj) = msg.as_object_mut() {
                obj.insert("transcriptOffset".into(), json!(row.message_rowid));
                if is_zcode {
                    obj.insert("transcriptOrder".into(), json!(row.transcript_order));
                }
            }
            out.push((
                row.message_rowid,
                json!({
                    "rowid": row.message_rowid,
                    "fingerprint": fingerprint,
                    "message": msg,
                }),
            ));
        }
    }
    Ok(out)
}
