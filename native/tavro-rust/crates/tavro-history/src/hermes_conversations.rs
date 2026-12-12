use crate::{HistoryError, hermes_sqlite::HermesSchema};
use rusqlite::{Connection, OptionalExtension, Row, types::ValueRef};
use serde_json::Value;
use std::{cmp::Ordering, collections::HashSet};

const LOCAL_POLICY_PREFIX: &str = "gateway.local_policy.v1:";

#[derive(Clone)]
pub(crate) struct HermesSessionRow {
    pub(crate) id: String,
    pub(crate) started_at: f64,
    pub(crate) source: Option<String>,
    pub(crate) session_key: Option<String>,
    pub(crate) model_config: Option<String>,
    pub(crate) ended_at: Option<f64>,
    pub(crate) end_reason: Option<String>,
    pub(crate) last_activity_at: Option<f64>,
    pub(crate) hidden: Option<i64>,
    pub(crate) archived: Option<i64>,
}

pub(crate) struct HermesConversation {
    pub(crate) segments: Vec<HermesSessionRow>,
}

struct SessionMarkers {
    branched_from: bool,
    reset_from: bool,
    delegate_from: bool,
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
        _ => Ok(None),
    }
}

fn map_session_row(row: &Row<'_>) -> Result<HermesSessionRow, rusqlite::Error> {
    // Column order matches SESSION_COLUMNS in hermes_sqlite.rs:
    // 0: id, 1: parent_session_id, 2: started_at, 3: source, 4: session_key,
    // 5: model, 6: model_config, 7: cwd, 8: title, 9: ended_at,
    // 10: end_reason, 11: last_activity_at, 12: hidden, 13: archived, 14: transcript_revision
    Ok(HermesSessionRow {
        id: row.get(0)?,
        started_at: opt_f64(row, 2)?.unwrap_or(0.0),
        source: opt_string(row, 3)?,
        session_key: opt_string(row, 4)?,
        model_config: opt_string(row, 6)?,
        ended_at: opt_f64(row, 9)?,
        end_reason: opt_string(row, 10)?,
        last_activity_at: opt_f64(row, 11)?,
        hidden: opt_i64(row, 12)?,
        archived: opt_i64(row, 13)?,
    })
}

fn markers_of(row: &HermesSessionRow) -> SessionMarkers {
    let parsed = row
        .model_config
        .as_deref()
        .and_then(|raw| serde_json::from_str::<Value>(raw).ok());
    let obj = parsed.as_ref().and_then(Value::as_object);
    let present = |key: &str| obj.and_then(|m| m.get(key)).is_some_and(|v| !v.is_null());
    SessionMarkers {
        branched_from: present("_branched_from"),
        reset_from: present("_reset_from"),
        delegate_from: present("_delegate_from"),
    }
}

fn is_reset_end_reason(reason: &str) -> bool {
    matches!(
        reason,
        "session_reset"
            | "session_switch"
            | "idle"
            | "daily"
            | "suspended"
            | "resume_pending_expired"
    )
}

fn is_reset_child(
    row: &HermesSessionRow,
    markers: &SessionMarkers,
    parent: &HermesSessionRow,
) -> bool {
    markers.reset_from
        || (parent
            .end_reason
            .as_deref()
            .is_some_and(is_reset_end_reason)
            && row.session_key.as_deref().is_some_and(|k| !k.is_empty())
            && row.session_key == parent.session_key)
}

fn is_continuation(child: &HermesSessionRow, parent: &HermesSessionRow) -> bool {
    let markers = markers_of(child);
    parent.end_reason.as_deref() == Some("compression")
        && !markers.branched_from
        && !markers.delegate_from
        && !is_reset_child(child, &markers, parent)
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

fn compare_continuations(left: &HermesSessionRow, right: &HermesSessionRow) -> Ordering {
    let rank_cmp = continuation_rank(left).cmp(&continuation_rank(right));
    if rank_cmp != Ordering::Equal {
        return rank_cmp;
    }
    let activity = |row: &HermesSessionRow| row.last_activity_at.unwrap_or(0.0).max(row.started_at);
    let act_cmp = activity(right)
        .partial_cmp(&activity(left))
        .unwrap_or(Ordering::Equal);
    if act_cmp != Ordering::Equal {
        return act_cmp;
    }
    let start_cmp = right
        .started_at
        .partial_cmp(&left.started_at)
        .unwrap_or(Ordering::Equal);
    if start_cmp != Ordering::Equal {
        return start_cmp;
    }
    right.id.cmp(&left.id)
}

fn parse_receipt_lineage(value: &str) -> Option<Vec<String>> {
    let parsed: Value = serde_json::from_str(value).ok()?;
    let obj = parsed.as_object()?;
    if !obj.get("session_id")?.is_string() {
        return None;
    }
    let lineage = obj.get("lineage")?.as_array()?;
    let mut ids = Vec::with_capacity(lineage.len());
    for item in lineage {
        ids.push(item.as_str()?.to_string());
    }
    Some(ids)
}

pub(crate) fn read_hermes_conversation(
    conn: &Connection,
    schema: &HermesSchema,
    id: &str,
) -> Result<Option<HermesConversation>, HistoryError> {
    let select = schema.session_select();
    let by_id_sql = format!("SELECT {select} FROM sessions WHERE id = ?");
    let by_parent_sql = format!("SELECT {select} FROM sessions WHERE parent_session_id = ?");
    let mut by_id_stmt = conn.prepare(&by_id_sql)?;
    let mut by_parent_stmt = conn.prepare(&by_parent_sql)?;

    let mut fetch_row = |session_id: &str| -> Result<Option<HermesSessionRow>, HistoryError> {
        Ok(by_id_stmt
            .query_row([session_id], map_session_row)
            .optional()?)
    };

    let mut start = id.to_string();
    if schema.has_state_meta {
        let key = format!("{LOCAL_POLICY_PREFIX}{id}");
        let stored: Option<String> = conn
            .query_row(
                "SELECT value FROM state_meta WHERE key = ?",
                [&key],
                |row| opt_string(row, 0),
            )
            .optional()?
            .flatten();
        if let Some(lineage) = stored.as_deref().and_then(parse_receipt_lineage)
            && lineage.len() > 1
        {
            let mut last_start: Option<String> = None;
            for (idx, seg_id) in lineage.iter().enumerate() {
                let is_reset_start = idx == 0 || {
                    let prev_end = fetch_row(&lineage[idx - 1])?.and_then(|r| r.end_reason);
                    prev_end.as_deref() == Some("session_reset")
                };
                if is_reset_start {
                    last_start = Some(seg_id.clone());
                }
            }
            if let Some(selected) = last_start {
                start = selected;
            }
        }
    }

    let Some(head) = fetch_row(&start)? else {
        return Ok(None);
    };
    if head.hidden.unwrap_or(0) != 0 || head.archived.unwrap_or(0) != 0 {
        return Ok(None);
    }

    let mut chain = vec![head];
    let mut seen = HashSet::new();
    seen.insert(chain[0].id.clone());

    loop {
        let current = chain.last().expect("chain is non-empty");
        if current.end_reason.as_deref() != Some("compression") {
            break;
        }
        let mut candidates = by_parent_stmt
            .query_map([&current.id], map_session_row)?
            .collect::<Result<Vec<_>, _>>()?;
        candidates.retain(|child| is_continuation(child, current));
        candidates.sort_by(compare_continuations);
        let Some(next) = candidates.into_iter().next() else {
            break;
        };
        if !seen.insert(next.id.clone()) {
            break;
        }
        chain.push(next);
    }

    Ok(Some(HermesConversation { segments: chain }))
}
