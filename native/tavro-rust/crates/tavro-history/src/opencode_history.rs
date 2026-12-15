use crate::{
    HistoryError,
    chat_types::{NativeChatBlock, NativeChatMessage, extract_js_trimmed},
    opencode_blocks::{OPENCODE_TRANSCRIPT_MAX_ROW_BYTES, OpenCodePartRow, opencode_messages},
};
use rusqlite::{Connection, OpenFlags, Row, ToSql, params_from_iter, types::ValueRef};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    io::{BufRead, Read, Write},
    path::Path,
    time::Duration,
};

const MAX_REQUEST_BYTES: usize = 64 * 1024;
const MAX_PAGE_BYTES: usize = 16 * 1024 * 1024;
const MAX_SCAN_ROWS: usize = 10_000;
const OPENCODE_TRANSCRIPT_MAX_WINDOW: usize = 2400;
const PART_ID_BATCH: usize = 100;
const V2_PART_ID_BATCH: usize = 500;
const MAX_SAFE_INTEGER: i64 = 9_007_199_254_740_991;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum OpenCodeAgent {
    #[default]
    Opencode,
    Zcode,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum OpenCodeRequest {
    Signal {
        #[serde(rename = "dbPath")]
        db_path: String,
        #[serde(rename = "sessionId")]
        session_id: String,
        #[serde(default)]
        agent: OpenCodeAgent,
    },
    Page {
        #[serde(rename = "dbPath")]
        db_path: String,
        #[serde(rename = "sessionId")]
        session_id: String,
        limit: i64,
        #[serde(rename = "beforeMessageRowId")]
        before_message_row_id: Option<i64>,
        #[serde(default)]
        agent: OpenCodeAgent,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenCodeTranscriptSignal {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cwd: Option<String>,
    pub message_count: i64,
    pub part_count: i64,
    pub max_message_row_id: i64,
    pub max_part_time_updated: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenCodeForkTipEvent {
    pub id: String,
    pub role: String,
    pub terminal: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenCodeTranscriptItem {
    pub rowid: i64,
    pub fingerprint: String,
    pub message: NativeChatMessage,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenCodeTranscriptPage {
    pub fork_tip: Vec<OpenCodeForkTipEvent>,
    pub items: Vec<OpenCodeTranscriptItem>,
    pub has_more: bool,
    pub before_message_row_id: Option<i64>,
}

#[derive(Serialize)]
#[serde(tag = "kind")]
enum OpenCodeResponse {
    #[serde(rename = "opencodeSignal")]
    Signal {
        signal: Option<OpenCodeTranscriptSignal>,
    },
    #[serde(rename = "opencodePage")]
    Page {
        page: Option<OpenCodeTranscriptPage>,
    },
    #[serde(rename = "opencodeError")]
    Error { message: String },
    #[serde(rename = "opencodeHistoryDone")]
    Done,
}

pub fn serve_opencode_history<R: BufRead, W: Write>(
    mut input: R,
    mut output: W,
) -> Result<(), HistoryError> {
    let mut line_buf = Vec::new();
    loop {
        line_buf.clear();
        let count = input
            .by_ref()
            .take((MAX_REQUEST_BYTES + 1) as u64)
            .read_until(b'\n', &mut line_buf)?;
        if count == 0 {
            write_response(&mut output, &OpenCodeResponse::Done)?;
            return Ok(());
        }
        if count > MAX_REQUEST_BYTES || !line_buf.ends_with(b"\n") {
            return Err(HistoryError::Invalid(
                "Invalid OpenCode history request frame".into(),
            ));
        }
        let line = std::str::from_utf8(&line_buf)
            .map_err(|_| HistoryError::Invalid("Invalid OpenCode history request encoding".into()))?
            .trim_end_matches(['\r', '\n']);
        if line.is_empty() {
            continue;
        }
        output.write_all(&handle_opencode_history_request(line)?)?;
        output.write_all(b"\n")?;
        output.flush()?;
    }
}

/// Handles one request JSON object and returns the single response JSON object bytes.
pub fn handle_opencode_history_request(line: &str) -> Result<Vec<u8>, HistoryError> {
    if line.len() > MAX_REQUEST_BYTES {
        return Err(HistoryError::Invalid(
            "Invalid OpenCode history request frame".into(),
        ));
    }
    let req: OpenCodeRequest = serde_json::from_str(line)?;
    let resp = match req {
        OpenCodeRequest::Signal {
            db_path,
            session_id,
            agent,
        } => match read_opencode_transcript_signal(&db_path, &session_id, agent) {
            Ok(signal) => OpenCodeResponse::Signal { signal },
            Err(message) => OpenCodeResponse::Error { message },
        },
        OpenCodeRequest::Page {
            db_path,
            session_id,
            limit,
            before_message_row_id,
            agent,
        } => match read_opencode_transcript_page(
            &db_path,
            &session_id,
            limit,
            before_message_row_id,
            agent,
        ) {
            Ok(page) => OpenCodeResponse::Page { page },
            Err(message) => OpenCodeResponse::Error { message },
        },
    };
    serde_json::to_vec(&resp).map_err(HistoryError::from)
}

fn write_response<W: Write>(output: &mut W, resp: &OpenCodeResponse) -> Result<(), HistoryError> {
    serde_json::to_writer(&mut *output, resp)?;
    output.write_all(b"\n")?;
    output.flush()?;
    Ok(())
}

fn opt_lossy_string(row: &Row<'_>, idx: usize) -> Result<Option<String>, String> {
    match row.get_ref(idx).map_err(|e| e.to_string())? {
        ValueRef::Null => Ok(None),
        ValueRef::Text(bytes) | ValueRef::Blob(bytes) => {
            Ok(Some(String::from_utf8_lossy(bytes).into_owned()))
        }
        _ => Ok(None),
    }
}

fn lossy_string_or_empty(row: &Row<'_>, idx: usize) -> Result<String, String> {
    Ok(opt_lossy_string(row, idx)?.unwrap_or_default())
}

fn opt_i64_or_zero(row: &Row<'_>, idx: usize) -> Result<i64, String> {
    match row.get_ref(idx).map_err(|e| e.to_string())? {
        ValueRef::Null => Ok(0),
        ValueRef::Integer(i) => Ok(i),
        ValueRef::Real(r) if r.is_finite() => Ok(r as i64),
        _ => Ok(0),
    }
}

fn open_readonly(db_path: &str) -> Result<Connection, String> {
    let conn = Connection::open_with_flags(
        Path::new(db_path),
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .map_err(|e| e.to_string())?;
    conn.busy_timeout(Duration::from_millis(2000))
        .map_err(|e| e.to_string())?;
    Ok(conn)
}

fn table_exists(conn: &Connection, table: &str) -> bool {
    conn.query_row(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1 LIMIT 1",
        [table],
        |_| Ok(()),
    )
    .is_ok()
}

fn column_exists(conn: &Connection, table: &str, column: &str) -> bool {
    let escaped = table.replace('"', "\"\"");
    let sql = format!("PRAGMA table_info(\"{escaped}\")");
    let Ok(mut stmt) = conn.prepare(&sql) else {
        return false;
    };
    let Ok(mut rows) = stmt.query([]) else {
        return false;
    };
    while let Ok(Some(row)) = rows.next() {
        if let Ok(name) = row.get::<_, String>(1)
            && name == column
        {
            return true;
        }
    }
    false
}

fn clamp_page_limit(limit: i64) -> usize {
    if limit <= 0 {
        return 1;
    }
    usize::try_from(limit)
        .unwrap_or(OPENCODE_TRANSCRIPT_MAX_WINDOW)
        .clamp(1, OPENCODE_TRANSCRIPT_MAX_WINDOW)
}

fn zcode_visibility_filter(agent: OpenCodeAgent, column: &str) -> &'static str {
    match agent {
        OpenCodeAgent::Opencode => "",
        OpenCodeAgent::Zcode => match column {
            "data" => {
                "AND COALESCE(json_extract(data, '$.semantics.transcriptVisibility'), 'visible') != 'hidden'"
            }
            _ => {
                "AND COALESCE(json_extract(m.data, '$.semantics.transcriptVisibility'), 'visible') != 'hidden'"
            }
        },
    }
}

fn zcode_transcript_order(
    conn: &Connection,
    agent: OpenCodeAgent,
    table: &str,
    alias: &str,
    direction: &str,
) -> String {
    let sequenced = agent == OpenCodeAgent::Zcode && column_exists(conn, table, "sequence");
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
    format!("{sequence}{alias}.time_created {direction}, {alias}.{tie_breaker} {direction}")
}

fn session_exists_v1(conn: &Connection, session_id: &str) -> bool {
    table_exists(conn, "session")
        && conn
            .query_row("SELECT 1 FROM session WHERE id = ?1", [session_id], |_| {
                Ok(())
            })
            .is_ok()
}

fn has_v2_session(conn: &Connection, session_id: &str) -> bool {
    table_exists(conn, "session_v2")
        && table_exists(conn, "session_message")
        && [
            "id",
            "session_id",
            "type",
            "seq",
            "data",
            "time_created",
            "time_updated",
        ]
        .iter()
        .all(|col| column_exists(conn, "session_message", col))
        && conn
            .query_row(
                "SELECT 1 FROM session_v2 WHERE id = ?1",
                [session_id],
                |_| Ok(()),
            )
            .is_ok()
}

fn has_v2_session_parts(conn: &Connection) -> bool {
    table_exists(conn, "session_part")
        && [
            "message_id",
            "session_id",
            "ordinal",
            "data",
            "time_updated",
        ]
        .iter()
        .all(|col| column_exists(conn, "session_part", col))
}

pub fn read_opencode_transcript_signal(
    db_path: &str,
    session_id: &str,
    agent: OpenCodeAgent,
) -> Result<Option<OpenCodeTranscriptSignal>, String> {
    let conn = open_readonly(db_path)?;
    if has_v2_session(&conn, session_id) {
        return read_v2_signal(&conn, session_id);
    }
    if !session_exists_v1(&conn, session_id) {
        return Ok(None);
    }
    let visibility = zcode_visibility_filter(agent, "data");
    let msg_sql = format!(
        "SELECT COUNT(*) AS message_count, COALESCE(MAX(rowid), 0) AS max_message_rowid,
         COALESCE(MAX(time_updated), 0) AS max_message_time_updated
         FROM message WHERE session_id = ?1 {visibility}"
    );
    let (message_count, max_message_row_id, max_msg_updated): (i64, i64, i64) = conn
        .query_row(&msg_sql, [session_id], |row| {
            Ok((
                row.get(0)?,
                row.get(1)?,
                match row.get_ref(2)? {
                    ValueRef::Integer(i) => i,
                    ValueRef::Real(r) if r.is_finite() => r as i64,
                    _ => 0,
                },
            ))
        })
        .map_err(|e| e.to_string())?;

    let part_filter = if agent == OpenCodeAgent::Zcode {
        format!("AND message_id IN (SELECT id FROM message WHERE session_id = ?2 {visibility})")
    } else {
        String::new()
    };
    let part_sql = format!(
        "SELECT COUNT(*) AS part_count, COALESCE(MAX(time_updated), 0) AS max_part_time_updated
         FROM part WHERE session_id = ?1 {part_filter}"
    );
    let (part_count, max_part_updated): (i64, i64) = if agent == OpenCodeAgent::Zcode {
        conn.query_row(&part_sql, [session_id, session_id], |row| {
            Ok((
                row.get(0)?,
                match row.get_ref(1)? {
                    ValueRef::Integer(i) => i,
                    ValueRef::Real(r) if r.is_finite() => r as i64,
                    _ => 0,
                },
            ))
        })
    } else {
        conn.query_row(&part_sql, [session_id], |row| {
            Ok((
                row.get(0)?,
                match row.get_ref(1)? {
                    ValueRef::Integer(i) => i,
                    ValueRef::Real(r) if r.is_finite() => r as i64,
                    _ => 0,
                },
            ))
        })
    }
    .map_err(|e| e.to_string())?;

    let cwd = if column_exists(&conn, "session", "directory") {
        conn.query_row(
            "SELECT directory FROM session WHERE id = ?1",
            [session_id],
            |row| match row.get_ref(0)? {
                ValueRef::Text(b) | ValueRef::Blob(b) => {
                    Ok(Some(String::from_utf8_lossy(b).into_owned()))
                }
                _ => Ok(None),
            },
        )
        .ok()
        .flatten()
        .and_then(|s| extract_js_trimmed(Some(&serde_json::Value::String(s))))
    } else {
        None
    };

    Ok(Some(OpenCodeTranscriptSignal {
        cwd,
        message_count,
        part_count,
        max_message_row_id,
        max_part_time_updated: if agent == OpenCodeAgent::Zcode {
            max_part_updated.max(max_msg_updated)
        } else {
            max_part_updated
        },
    }))
}

fn read_v2_signal(
    conn: &Connection,
    session_id: &str,
) -> Result<Option<OpenCodeTranscriptSignal>, String> {
    let (count, latest, updated): (i64, i64, i64) = conn
        .query_row(
            "SELECT COUNT(*) AS count, COALESCE(MAX(seq), 0) AS latest,
             COALESCE(MAX(time_updated), 0) AS updated FROM session_message WHERE session_id = ?1",
            [session_id],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    match row.get_ref(2)? {
                        ValueRef::Integer(i) => i,
                        ValueRef::Real(r) if r.is_finite() => r as i64,
                        _ => 0,
                    },
                ))
            },
        )
        .map_err(|_| "OpenCode transcript signal is invalid".to_string())?;

    let (part_count, part_updated): (i64, i64) = if has_v2_session_parts(conn) {
        conn.query_row(
            "SELECT COUNT(*) AS count, COALESCE(MAX(time_updated), 0) AS updated
             FROM session_part WHERE session_id = ?1",
            [session_id],
            |row| {
                Ok((
                    row.get(0)?,
                    match row.get_ref(1)? {
                        ValueRef::Integer(i) => i,
                        ValueRef::Real(r) if r.is_finite() => r as i64,
                        _ => 0,
                    },
                ))
            },
        )
        .map_err(|_| "OpenCode transcript signal is invalid".to_string())?
    } else {
        (0, 0)
    };

    let cwd = if column_exists(conn, "session_v2", "directory") {
        conn.query_row(
            "SELECT directory FROM session_v2 WHERE id = ?1",
            [session_id],
            |row| match row.get_ref(0)? {
                ValueRef::Text(b) | ValueRef::Blob(b) => {
                    Ok(Some(String::from_utf8_lossy(b).into_owned()))
                }
                _ => Ok(None),
            },
        )
        .ok()
        .flatten()
        .and_then(|s| extract_js_trimmed(Some(&serde_json::Value::String(s))))
    } else {
        None
    };

    Ok(Some(OpenCodeTranscriptSignal {
        cwd,
        message_count: count,
        part_count,
        max_message_row_id: latest,
        max_part_time_updated: updated.max(part_updated),
    }))
}

struct V1MessageRow {
    message_rowid: i64,
    transcript_order: i64,
    id: String,
    time_created: i64,
    time_updated: i64,
    data: Option<String>,
}

pub fn read_opencode_transcript_page(
    db_path: &str,
    session_id: &str,
    raw_limit: i64,
    before_message_row_id: Option<i64>,
    agent: OpenCodeAgent,
) -> Result<Option<OpenCodeTranscriptPage>, String> {
    let conn = open_readonly(db_path)?;
    if has_v2_session(&conn, session_id) {
        return read_v2_page(&conn, session_id, raw_limit, before_message_row_id).map(Some);
    }
    if !session_exists_v1(&conn, session_id) {
        return Ok(None);
    }
    let limit = clamp_page_limit(raw_limit);
    let ranked = agent == OpenCodeAgent::Zcode;
    if ranked
        && let Some(cursor_id) = before_message_row_id
        && conn
            .query_row(
                "SELECT 1 FROM message WHERE session_id = ?1 AND rowid = ?2",
                rusqlite::params![session_id, cursor_id],
                |_| Ok(()),
            )
            .is_err()
    {
        return Err("Transcript pagination cursor was removed; reload the conversation".into());
    }

    let order_column = if ranked {
        "ordered.transcript_order"
    } else {
        "m.rowid"
    };
    let ordered_cte = if ranked {
        let ord = zcode_transcript_order(&conn, agent, "message", "m", "ASC");
        format!(
            "WITH ordered AS (
              SELECT m.rowid AS storage_rowid, ROW_NUMBER() OVER (
                ORDER BY {ord}
              ) AS transcript_order FROM message m WHERE session_id = ?1
            ) "
        )
    } else {
        String::new()
    };
    let join_clause = if ranked {
        "JOIN ordered ON ordered.storage_rowid = m.rowid "
    } else {
        ""
    };
    let cursor_clause = if ranked {
        "COALESCE((SELECT transcript_order FROM ordered WHERE storage_rowid = ?3), 9007199254740991)"
    } else {
        "?3"
    };
    let visibility = zcode_visibility_filter(agent, "m.data");
    let select_sql = if ranked {
        format!(
            "{ordered_cte}SELECT m.rowid AS message_rowid, {order_column} AS transcript_order, m.id, m.time_created, m.time_updated, CASE WHEN length(CAST(m.data AS BLOB)) <= {OPENCODE_TRANSCRIPT_MAX_ROW_BYTES} THEN m.data ELSE NULL END AS data
             FROM message m {join_clause}
             WHERE m.session_id = ?2 AND {order_column} < {cursor_clause} {visibility}
             ORDER BY {order_column} DESC
             LIMIT ?4"
        )
    } else {
        format!(
            "SELECT m.rowid AS message_rowid, m.rowid AS transcript_order, m.id, m.time_created, m.time_updated, CASE WHEN length(CAST(m.data AS BLOB)) <= {OPENCODE_TRANSCRIPT_MAX_ROW_BYTES} THEN m.data ELSE NULL END AS data
             FROM message m
             WHERE m.session_id = ?1 AND m.rowid < ?2 {visibility}
             ORDER BY m.rowid DESC
             LIMIT ?3"
        )
    };

    let mut select_stmt = conn.prepare(&select_sql).map_err(|e| e.to_string())?;
    let mut collected: Vec<OpenCodeTranscriptItem> = Vec::new();
    let mut fork_tip: Vec<OpenCodeForkTipEvent> = Vec::new();
    let mut scanned_rows = 0usize;
    let mut page_bytes = 0usize;
    let mut raw_budget = 0usize;
    let mut cursor = before_message_row_id;
    let mut has_more = false;

    loop {
        let bound_cursor = cursor.unwrap_or(MAX_SAFE_INTEGER);
        let limit_plus_one = (limit + 1) as i64;
        let mut rows: Vec<V1MessageRow> = Vec::new();
        let mut sql_rows = if ranked {
            select_stmt.query(rusqlite::params![
                session_id,
                session_id,
                bound_cursor,
                limit_plus_one
            ])
        } else {
            select_stmt.query(rusqlite::params![session_id, bound_cursor, limit_plus_one])
        }
        .map_err(|e| e.to_string())?;

        while let Some(row) = sql_rows.next().map_err(|e| e.to_string())? {
            let id = lossy_string_or_empty(row, 2)?;
            let data = opt_lossy_string(row, 5)?;
            raw_budget += id.len() + data.as_ref().map_or(0, |s| s.len());
            if rows.len() >= MAX_SCAN_ROWS || raw_budget > MAX_PAGE_BYTES {
                return Err("OpenCode transcript query exceeds its read limit".into());
            }
            rows.push(V1MessageRow {
                message_rowid: opt_i64_or_zero(row, 0)?,
                transcript_order: opt_i64_or_zero(row, 1)?,
                id,
                time_created: opt_i64_or_zero(row, 3)?,
                time_updated: opt_i64_or_zero(row, 4)?,
                data,
            });
        }
        drop(sql_rows);

        scanned_rows += rows.len();
        if scanned_rows > MAX_SCAN_ROWS {
            return Err("OpenCode transcript page exceeds its scan limit".into());
        }
        if rows.is_empty() {
            break;
        }
        has_more = rows.len() > limit;
        let selected = if has_more { &rows[..limit] } else { &rows[..] };
        cursor = Some(selected.last().expect("non-empty selected").message_rowid);
        let mapped = map_v1_message_rows(
            &conn,
            session_id,
            selected,
            &mut raw_budget,
            &mut fork_tip,
            agent,
        )?;
        for item in mapped {
            let item_bytes = serde_json::to_vec(&item).map_err(|e| e.to_string())?.len();
            page_bytes += item_bytes + 1;
            if page_bytes > MAX_PAGE_BYTES {
                return Err("OpenCode transcript page exceeds its byte limit".into());
            }
            collected.push(item);
        }
        if !has_more || collected.len() >= limit {
            break;
        }
    }

    let mut retained = limit.min(collected.len());
    while retained < collected.len() && collected[retained].rowid == collected[retained - 1].rowid
    {
        retained += 1;
    }
    let overshot = retained < collected.len();
    if overshot {
        collected.truncate(retained);
    }
    collected.reverse();
    fork_tip.reverse();
    let before_id = if overshot {
        collected.first().map(|item| item.rowid)
    } else {
        cursor
    };

    Ok(Some(OpenCodeTranscriptPage {
        fork_tip,
        items: collected,
        has_more: has_more || overshot,
        before_message_row_id: before_id,
    }))
}

fn map_v1_message_rows(
    conn: &Connection,
    session_id: &str,
    rows: &[V1MessageRow],
    raw_budget: &mut usize,
    fork_tip: &mut Vec<OpenCodeForkTipEvent>,
    agent: OpenCodeAgent,
) -> Result<Vec<OpenCodeTranscriptItem>, String> {
    if rows.is_empty() {
        return Ok(Vec::new());
    }
    let mut parts_by_message: HashMap<String, Vec<OpenCodePartRow>> = HashMap::new();
    let part_order = if agent == OpenCodeAgent::Zcode {
        zcode_transcript_order(conn, agent, "part", "p", "ASC")
    } else {
        "rowid".to_string()
    };

    for batch in rows.chunks(PART_ID_BATCH) {
        let placeholders = std::iter::repeat_n("?", batch.len())
            .collect::<Vec<_>>()
            .join(", ");
        let sql = format!(
            "SELECT message_id, time_updated, CASE WHEN length(CAST(data AS BLOB)) <= {OPENCODE_TRANSCRIPT_MAX_ROW_BYTES} THEN data ELSE NULL END AS data
             FROM part p WHERE session_id = ? AND message_id IN ({placeholders})
             ORDER BY {part_order} LIMIT 10001"
        );
        let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
        let mut params: Vec<&dyn ToSql> = Vec::with_capacity(batch.len() + 1);
        params.push(&session_id);
        for row in batch {
            params.push(&row.id);
        }
        let mut part_rows_iter = stmt
            .query(params_from_iter(params))
            .map_err(|e| e.to_string())?;
        let mut count = 0usize;
        while let Some(part_row) = part_rows_iter.next().map_err(|e| e.to_string())? {
            count += 1;
            if count > MAX_SCAN_ROWS {
                return Err("OpenCode transcript parts exceed their read limit".into());
            }
            let message_id = lossy_string_or_empty(part_row, 0)?;
            let time_updated = opt_i64_or_zero(part_row, 1)?;
            let data = opt_lossy_string(part_row, 2)?;
            *raw_budget += message_id.len() + data.as_ref().map_or(0, |s| s.len());
            if *raw_budget > MAX_PAGE_BYTES {
                return Err("OpenCode transcript query exceeds its read limit".into());
            }
            parts_by_message
                .entry(message_id)
                .or_default()
                .push(OpenCodePartRow { time_updated, data });
        }
    }

    let mut items = Vec::new();
    for row in rows {
        let part_list = parts_by_message
            .get(&row.id)
            .map(Vec::as_slice)
            .unwrap_or(&[]);
        let record: Option<serde_json::Map<String, serde_json::Value>> = row
            .data
            .as_deref()
            .and_then(|s| serde_json::from_str::<serde_json::Value>(s).ok())
            .and_then(|v| match v {
                serde_json::Value::Object(m) => Some(m),
                _ => None,
            });
        let role_str = record
            .as_ref()
            .and_then(|m| m.get("role"))
            .and_then(|v| v.as_str())
            .unwrap_or("undefined")
            .to_string();
        let terminal = record.as_ref().is_some_and(|m| {
            m.get("role").and_then(|v| v.as_str()) == Some("assistant")
                && m.get("time")
                    .and_then(|v| v.as_object())
                    .and_then(|t| t.get("completed"))
                    .is_some_and(|v| v.is_number())
                && m.get("finish").and_then(|v| v.as_str()) != Some("tool-calls")
        });
        fork_tip.push(OpenCodeForkTipEvent {
            id: row.id.clone(),
            role: role_str,
            terminal,
        });

        let role = match extract_js_trimmed(record.as_ref().and_then(|m| m.get("role"))).as_deref()
        {
            Some("user") => "user",
            Some("assistant") => "assistant",
            _ => "system",
        };
        let fallback_part = [OpenCodePartRow {
            time_updated: row.time_updated,
            data: None,
        }];
        let messages = opencode_messages(
            &row.id,
            role,
            Some(row.time_created),
            if row.data.is_none() {
                &fallback_part
            } else {
                part_list
            },
            Vec::new(),
        );
        let updated = part_list
            .iter()
            .map(|p| p.time_updated)
            .max()
            .unwrap_or(0);
        let fingerprint = format!("{}:{}:{updated}", row.time_updated, part_list.len());
        for mut message in messages.into_iter().rev() {
            message.transcript_offset = Some(row.message_rowid);
            if agent == OpenCodeAgent::Zcode {
                message.transcript_order = Some(row.transcript_order);
            }
            items.push(OpenCodeTranscriptItem {
                rowid: row.message_rowid,
                fingerprint: fingerprint.clone(),
                message,
            });
        }
    }
    Ok(items)
}

struct V2MessageRow {
    cursor: i64,
    id: String,
    row_type: String,
    time_created: i64,
    time_updated: i64,
    data: Option<String>,
}

fn read_v2_page(
    conn: &Connection,
    session_id: &str,
    raw_limit: i64,
    before_message_row_id: Option<i64>,
) -> Result<OpenCodeTranscriptPage, String> {
    let limit = clamp_page_limit(raw_limit);
    let has_parts = has_v2_session_parts(conn);
    let sql = format!(
        "SELECT seq AS cursor, id, type, time_created, time_updated,
         CASE WHEN length(CAST(data AS BLOB)) <= {OPENCODE_TRANSCRIPT_MAX_ROW_BYTES} THEN data ELSE NULL END AS data
         FROM session_message WHERE session_id = ?1 AND seq < ?2 ORDER BY seq DESC LIMIT ?3"
    );
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let mut items: Vec<OpenCodeTranscriptItem> = Vec::new();
    let mut fork_tip: Vec<OpenCodeForkTipEvent> = Vec::new();
    let mut cursor = before_message_row_id.unwrap_or(MAX_SAFE_INTEGER);
    let mut scanned_rows = 0usize;
    let mut bytes = 0usize;
    let mut page_bytes = 0usize;
    let mut has_more = false;
    let batch_size = (limit + 1).min(8);

    while items.len() < limit {
        let mut rows: Vec<V2MessageRow> = Vec::new();
        let mut sql_rows = stmt
            .query(rusqlite::params![session_id, cursor, batch_size as i64])
            .map_err(|e| e.to_string())?;
        while let Some(row) = sql_rows.next().map_err(|e| e.to_string())? {
            rows.push(V2MessageRow {
                cursor: opt_i64_or_zero(row, 0)?,
                id: lossy_string_or_empty(row, 1)?,
                row_type: lossy_string_or_empty(row, 2)?,
                time_created: opt_i64_or_zero(row, 3)?,
                time_updated: opt_i64_or_zero(row, 4)?,
                data: opt_lossy_string(row, 5)?,
            });
        }
        drop(sql_rows);

        if has_parts {
            hydrate_v2_session_parts(conn, session_id, &mut rows)?;
        }

        has_more = rows.len() == batch_size;
        if rows.is_empty() {
            break;
        }
        for row in rows {
            bytes += row.id.len() + row.row_type.len() + row.data.as_ref().map_or(0, |s| s.len());
            scanned_rows += 1;
            if scanned_rows > MAX_SCAN_ROWS || bytes > MAX_PAGE_BYTES {
                return Err("OpenCode transcript page exceeds its read limit".into());
            }
            let record: Option<serde_json::Map<String, serde_json::Value>> = row
                .data
                .as_deref()
                .and_then(|s| serde_json::from_str::<serde_json::Value>(s).ok())
                .and_then(|v| match v {
                    serde_json::Value::Object(m) => Some(m),
                    _ => None,
                });
            let outcome = record
                .as_ref()
                .and_then(|m| m.get("outcome"))
                .and_then(|v| v.as_str());
            fork_tip.push(OpenCodeForkTipEvent {
                id: format!("opencode:{}", row.id),
                role: if row.row_type == "idle" {
                    "terminal".to_string()
                } else {
                    row.row_type.clone()
                },
                terminal: row.row_type == "idle"
                    && matches!(outcome, Some("succeeded" | "interrupted" | "failed")),
            });
            let mapped = map_v2_message_items(&row, record.as_ref())?;
            cursor = row.cursor;
            for item in mapped {
                page_bytes += serde_json::to_vec(&item).map_err(|e| e.to_string())?.len() + 1;
                if page_bytes > MAX_PAGE_BYTES {
                    return Err("OpenCode transcript page exceeds its read limit".into());
                }
                items.push(item);
            }
            if items.len() >= limit {
                has_more = conn
                    .query_row(
                        "SELECT 1 FROM session_message WHERE session_id = ?1 AND seq < ?2 LIMIT 1",
                        rusqlite::params![session_id, cursor],
                        |_| Ok(()),
                    )
                    .is_ok();
                break;
            }
        }
        if !has_more {
            break;
        }
    }

    items.reverse();
    fork_tip.reverse();
    Ok(OpenCodeTranscriptPage {
        items,
        has_more,
        before_message_row_id: if scanned_rows > 0 { Some(cursor) } else { None },
        fork_tip,
    })
}

fn hydrate_v2_session_parts(
    conn: &Connection,
    session_id: &str,
    rows: &mut [V2MessageRow],
) -> Result<(), String> {
    let mut targets: HashMap<String, serde_json::Map<String, serde_json::Value>> = HashMap::new();
    for row in rows.iter() {
        if row.row_type != "assistant" {
            continue;
        }
        let Some(raw) = row.data.as_deref() else {
            continue;
        };
        if let Ok(serde_json::Value::Object(map)) = serde_json::from_str::<serde_json::Value>(raw)
            && map
                .get("content")
                .and_then(|v| v.as_array())
                .is_some_and(Vec::is_empty)
        {
            targets.insert(row.id.clone(), map);
        }
    }
    if targets.is_empty() {
        return Ok(());
    }
    let ids: Vec<String> = targets.keys().cloned().collect();
    let mut parts: HashMap<String, Option<Vec<serde_json::Value>>> = HashMap::new();
    let mut sizes: HashMap<String, usize> = HashMap::new();

    for batch in ids.chunks(V2_PART_ID_BATCH) {
        let placeholders = std::iter::repeat_n("?", batch.len())
            .collect::<Vec<_>>()
            .join(",");
        let sql = format!(
            "SELECT message_id, CASE WHEN length(CAST(data AS BLOB)) <= {OPENCODE_TRANSCRIPT_MAX_ROW_BYTES} THEN data ELSE NULL END AS data
             FROM session_part WHERE session_id = ? AND message_id IN ({placeholders}) ORDER BY message_id, ordinal"
        );
        let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
        let mut params: Vec<&dyn ToSql> = Vec::with_capacity(batch.len() + 1);
        params.push(&session_id);
        for id in batch {
            params.push(id);
        }
        let mut part_rows = stmt
            .query(params_from_iter(params))
            .map_err(|e| e.to_string())?;
        while let Some(part_row) = part_rows.next().map_err(|e| e.to_string())? {
            let message_id = lossy_string_or_empty(part_row, 0)?;
            if matches!(parts.get(&message_id), Some(None)) {
                continue;
            }
            let data = opt_lossy_string(part_row, 1)?;
            let size = sizes.get(&message_id).copied().unwrap_or(0)
                + data.as_ref().map_or(0, |s| s.len());
            sizes.insert(message_id.clone(), size);
            let Some(raw) = data.filter(|_| size <= OPENCODE_TRANSCRIPT_MAX_ROW_BYTES) else {
                parts.insert(message_id, None);
                continue;
            };
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw)
                && val.is_object()
            {
                parts
                    .entry(message_id)
                    .or_insert_with(|| Some(Vec::new()))
                    .as_mut()
                    .expect("initialized Some")
                    .push(val);
            }
        }
    }

    for row in rows.iter_mut() {
        let Some(mut record) = targets.remove(&row.id) else {
            continue;
        };
        let Some(content_opt) = parts.remove(&row.id) else {
            continue;
        };
        match content_opt {
            None => row.data = None,
            Some(content) => {
                record.insert("content".to_string(), serde_json::Value::Array(content));
                row.data = Some(
                    serde_json::to_string(&serde_json::Value::Object(record))
                        .map_err(|e| e.to_string())?,
                );
            }
        }
    }
    Ok(())
}

fn map_v2_message_items(
    row: &V2MessageRow,
    record: Option<&serde_json::Map<String, serde_json::Value>>,
) -> Result<Vec<OpenCodeTranscriptItem>, String> {
    if !matches!(row.row_type.as_str(), "user" | "assistant" | "idle") {
        return Ok(Vec::new());
    }
    let msg_id = format!("opencode:{}", row.id);
    if row.data.is_none() {
        let omission = [OpenCodePartRow {
            time_updated: row.time_updated,
            data: None,
        }];
        let messages = opencode_messages(&msg_id, "system", Some(row.time_created), &omission, Vec::new());
        let fp = format!("{}:omitted", row.time_updated);
        return Ok(messages
            .into_iter()
            .map(|mut message| {
                message.transcript_offset = Some(row.cursor);
                OpenCodeTranscriptItem {
                    rowid: row.cursor,
                    fingerprint: fp.clone(),
                    message,
                }
            })
            .collect());
    }
    let raw_data = row.data.as_deref().expect("checked is_some");
    let Some(record) = record else {
        return Err("OpenCode transcript message contains invalid JSON".into());
    };
    let mut content: Vec<serde_json::Value> =
        if let Some(arr) = record.get("content").and_then(|v| v.as_array()) {
            arr.clone()
        } else if let Some(text) = record.get("text").and_then(|v| v.as_str()) {
            vec![serde_json::json!({ "type": "text", "text": text })]
        } else {
            Vec::new()
        };
    if row.row_type == "user"
        && let Some(files) = record.get("files").and_then(|v| v.as_array())
    {
        for file in files {
            let Some(att) = file.as_object() else {
                continue;
            };
            let url = if let Some(uri) = att.get("uri").and_then(|v| v.as_str()) {
                Some(uri.to_string())
            } else if let (Some(data), Some(mime)) = (
                att.get("data").and_then(|v| v.as_str()),
                att.get("mime").and_then(|v| v.as_str()),
            ) {
                Some(format!("data:{mime};base64,{data}"))
            } else {
                None
            };
            if let Some(url) = url {
                content.push(serde_json::json!({
                    "type": "file",
                    "url": url,
                    "mime": att.get("mime").cloned().unwrap_or(serde_json::Value::Null),
                    "filename": att.get("name").cloned().unwrap_or(serde_json::Value::Null),
                }));
            }
        }
    }

    let mut parts = Vec::with_capacity(content.len());
    for val in content {
        let Some(mut item) = val.as_object().cloned() else {
            continue;
        };
        if item.get("type").and_then(|v| v.as_str()) != Some("tool") {
            parts.push(OpenCodePartRow {
                time_updated: row.time_updated,
                data: Some(serde_json::to_string(&item).map_err(|e| e.to_string())?),
            });
            continue;
        }
        let mut state = item
            .get("state")
            .and_then(|v| v.as_object())
            .cloned()
            .unwrap_or_default();
        if let Some(arr) = state.get("content").and_then(|v| v.as_array()) {
            let joined = arr
                .iter()
                .filter_map(|v| {
                    v.as_object()
                        .and_then(|o| o.get("text"))
                        .and_then(|t| t.as_str())
                })
                .collect::<Vec<_>>()
                .join("\n");
            state.insert("output".to_string(), serde_json::Value::String(joined));
        }
        if let Some(name) = item.get("name").cloned() {
            item.insert("tool".to_string(), name);
        }
        item.insert("state".to_string(), serde_json::Value::Object(state));
        parts.push(OpenCodePartRow {
            time_updated: row.time_updated,
            data: Some(serde_json::to_string(&item).map_err(|e| e.to_string())?),
        });
    }

    let mut extra_blocks = Vec::new();
    if let Some(err_msg) = record
        .get("error")
        .and_then(|v| v.as_object())
        .and_then(|e| e.get("message"))
        .and_then(|v| v.as_str())
    {
        extra_blocks.push(NativeChatBlock::Text {
            text: err_msg.to_string(),
            presentation: None,
            tone: None,
        });
    }
    if row.row_type == "idle"
        && record.get("outcome").and_then(|v| v.as_str()) == Some("interrupted")
    {
        extra_blocks.push(NativeChatBlock::Text {
            text: "Conversation interrupted".to_string(),
            presentation: None,
            tone: None,
        });
    }
    let role = if row.row_type == "idle" {
        "system"
    } else {
        row.row_type.as_str()
    };
    let messages = opencode_messages(&msg_id, role, Some(row.time_created), &parts, extra_blocks);
    let hash = Sha256::digest(raw_data.as_bytes());
    let mut hex = String::with_capacity(64);
    for byte in hash {
        use std::fmt::Write;
        let _ = write!(&mut hex, "{byte:02x}");
    }
    let fp = format!("{}:{hex}", row.time_updated);
    Ok(messages
        .into_iter()
        .rev()
        .map(|mut message| {
            message.transcript_offset = Some(row.cursor);
            OpenCodeTranscriptItem {
                rowid: row.cursor,
                fingerprint: fp.clone(),
                message,
            }
        })
        .collect())
}
