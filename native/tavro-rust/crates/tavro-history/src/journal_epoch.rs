use crate::HistoryError;
use crate::journal_types::{
    AGENT_SESSION_JOURNAL_SCHEMA_VERSION, EPOCH_ROW_PAGE_SIZE, JournalContextReadSince,
    JournalCursor, JournalCursorRange, JournalDamage, JournalEpochVerification,
    JournalNewerMarker, JournalResume, JournalStoredRow,
};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::Value;
use sha2::{Digest, Sha256};

const FIRST_JOURNAL_SEQUENCE: i64 = 1;

const KNOWN_ROW_KINDS: &[&str] = &[
    "epoch",
    "item",
    "tombstone",
    "submission",
    "dispatch",
    "lifecycle-batch",
    "queue",
];

fn bytes_to_hex(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        use std::fmt::Write;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

/// Public context identity changes without changing the physical journal's ownership/order.
/// Byte-identical to TS `journalContextEpoch`:
/// `boundary > 1 ? "context-v1:" + sha256(JSON.stringify([epoch, boundary])) : epoch`
pub fn journal_context_epoch(epoch: &str, boundary: i64) -> String {
    if boundary > 1 {
        let serialized = serde_json::to_string(&(epoch, boundary))
            .expect("serializing (epoch, boundary) tuple never fails");
        let digest = Sha256::digest(serialized.as_bytes());
        format!("context-v1:{}", bytes_to_hex(&digest))
    } else {
        epoch.to_string()
    }
}

pub fn journal_wrote_before_open(
    current_epoch: &str,
    opened_through: &JournalCursor,
    sequence: Option<i64>,
) -> bool {
    match sequence {
        Some(seq) => current_epoch == opened_through.epoch && seq <= opened_through.sequence,
        None => false,
    }
}

/// Reload snapshots for epoch mismatches, rolled-back prefixes or compacted cursors.
pub fn resolve_journal_resume(
    range: &JournalCursorRange,
    cursor: &JournalCursor,
) -> JournalResume {
    if cursor.epoch != range.epoch {
        return JournalResume::Reset {
            ok: false,
            reset: "epoch_changed".to_string(),
        };
    }
    if cursor.sequence > range.last_sequence {
        return JournalResume::Reset {
            ok: false,
            reset: "cursor_ahead".to_string(),
        };
    }
    if cursor.sequence < range.oldest_sequence - 1 {
        return JournalResume::Reset {
            ok: false,
            reset: "cursor_compacted".to_string(),
        };
    }
    JournalResume::Ok {
        ok: true,
        after_sequence: cursor.sequence,
    }
}

/// Gaps invalidate replay; never render a partial timeline.
pub fn find_sequence_gap(sequences: &[i64], expected_first: i64) -> Option<i64> {
    for (expected, &seq) in (expected_first..).zip(sequences.iter()) {
        if seq != expected {
            return Some(expected);
        }
    }
    None
}

pub fn read_journal_session_epoch(
    conn: &Connection,
    session_id: &str,
) -> Result<Option<String>, HistoryError> {
    Ok(conn
        .query_row(
            "SELECT epoch FROM journal_sessions WHERE session_id = ?",
            params![session_id],
            |row| row.get::<_, String>(0),
        )
        .optional()?)
}

pub fn read_journal_rows_after(
    conn: &Connection,
    session_id: &str,
    epoch: &str,
    after_seq: i64,
    limit: Option<i64>,
) -> Result<Vec<JournalStoredRow>, HistoryError> {
    let rows = if let Some(lim) = limit {
        let mut stmt = conn.prepare(
            "SELECT seq, ts, row_json FROM journal_rows
             WHERE session_id = ? AND epoch = ? AND seq > ? ORDER BY seq ASC LIMIT ?",
        )?;
        let mapped = stmt.query_map(params![session_id, epoch, after_seq, lim], |row| {
            Ok(JournalStoredRow {
                epoch: epoch.to_string(),
                seq: row.get(0)?,
                ts: row.get(1)?,
                row_json: row.get(2)?,
            })
        })?;
        mapped.collect::<Result<Vec<_>, _>>()?
    } else {
        let mut stmt = conn.prepare(
            "SELECT seq, ts, row_json FROM journal_rows
             WHERE session_id = ? AND epoch = ? AND seq > ? ORDER BY seq ASC",
        )?;
        let mapped = stmt.query_map(params![session_id, epoch, after_seq], |row| {
            Ok(JournalStoredRow {
                epoch: epoch.to_string(),
                seq: row.get(0)?,
                ts: row.get(1)?,
                row_json: row.get(2)?,
            })
        })?;
        mapped.collect::<Result<Vec<_>, _>>()?
    };
    Ok(rows)
}

#[derive(Debug)]
pub enum RowEnvelopeVerdict {
    Valid {
        kind: String,
        epoch: String,
        seq: i64,
        value: Value,
    },
    UnreadableNewer,
    Invalid,
}

/// Validates durable row JSON envelope: version admission, known kind, integer seq/fence/ts, epoch string.
pub fn parse_journal_row_envelope(
    row_json: &str,
    max_supported_version: i64,
) -> RowEnvelopeVerdict {
    let Ok(value) = serde_json::from_str::<Value>(row_json) else {
        return RowEnvelopeVerdict::Invalid;
    };
    let Some(obj) = value.as_object() else {
        return RowEnvelopeVerdict::Invalid;
    };
    let Some(v) = obj.get("v").and_then(Value::as_i64) else {
        return RowEnvelopeVerdict::Invalid;
    };
    if v < 1 {
        return RowEnvelopeVerdict::Invalid;
    }
    if v > max_supported_version {
        return RowEnvelopeVerdict::UnreadableNewer;
    }
    let Some(kind) = obj.get("kind").and_then(Value::as_str) else {
        return RowEnvelopeVerdict::Invalid;
    };
    if !KNOWN_ROW_KINDS.contains(&kind) {
        return RowEnvelopeVerdict::UnreadableNewer;
    }
    let Some(epoch) = obj.get("epoch").and_then(Value::as_str) else {
        return RowEnvelopeVerdict::Invalid;
    };
    if epoch.is_empty() {
        return RowEnvelopeVerdict::Invalid;
    }
    let Some(seq) = obj.get("seq").and_then(Value::as_i64) else {
        return RowEnvelopeVerdict::Invalid;
    };
    if seq < FIRST_JOURNAL_SEQUENCE {
        return RowEnvelopeVerdict::Invalid;
    }
    let Some(fence) = obj.get("fence").and_then(Value::as_i64) else {
        return RowEnvelopeVerdict::Invalid;
    };
    if fence < 0 {
        return RowEnvelopeVerdict::Invalid;
    }
    let Some(ts) = obj.get("ts").and_then(Value::as_i64) else {
        return RowEnvelopeVerdict::Invalid;
    };
    if ts < 0 {
        return RowEnvelopeVerdict::Invalid;
    }

    RowEnvelopeVerdict::Valid {
        kind: kind.to_string(),
        epoch: epoch.to_string(),
        seq,
        value,
    }
}

/// Verifies a session's stored `journal_rows` in bounded 128-row pages, checking epoch anchor,
/// sequence continuity, row envelope validity, future-version markers, and context boundary.
pub fn verify_journal_epoch(
    conn: &Connection,
    session_id: &str,
    max_supported_version: Option<i64>,
) -> Result<JournalEpochVerification, HistoryError> {
    let max_v = max_supported_version.unwrap_or(AGENT_SESSION_JOURNAL_SCHEMA_VERSION);
    let Some(epoch) = read_journal_session_epoch(conn, session_id)? else {
        return Ok(JournalEpochVerification {
            exists: false,
            epoch: None,
            context_epoch: None,
            context_boundary: 1,
            last_sequence: 0,
            oldest_sequence: 1,
            row_count: 0,
            newer: None,
            damage: None,
        });
    };

    let mut after_seq = i64::MIN;
    let mut expected_seq = FIRST_JOURNAL_SEQUENCE;
    let mut anchored = false;
    let mut context_boundary = 1i64;
    let mut last_sequence = 0i64;
    let mut oldest_sequence: Option<i64> = None;
    let mut row_count = 0usize;
    let mut newer: Option<JournalNewerMarker> = None;
    let mut damage: Option<JournalDamage> = None;

    loop {
        let page =
            read_journal_rows_after(conn, session_id, &epoch, after_seq, Some(EPOCH_ROW_PAGE_SIZE))?;
        if page.is_empty() {
            break;
        }
        let page_len = page.len() as i64;
        for entry in &page {
            row_count += 1;
            if oldest_sequence.is_none() {
                oldest_sequence = Some(entry.seq);
            }
            match parse_journal_row_envelope(&entry.row_json, max_v) {
                RowEnvelopeVerdict::UnreadableNewer => {
                    newer = Some(JournalNewerMarker {
                        sequence: entry.seq,
                    });
                    // Newer content outranks adjacent damage; stop immediately.
                    damage = None;
                    return Ok(JournalEpochVerification {
                        exists: true,
                        context_epoch: Some(journal_context_epoch(&epoch, context_boundary)),
                        epoch: Some(epoch),
                        context_boundary,
                        last_sequence,
                        oldest_sequence: oldest_sequence.unwrap_or(1),
                        row_count,
                        newer,
                        damage,
                    });
                }
                RowEnvelopeVerdict::Invalid => {
                    if damage.is_none() {
                        damage = Some(JournalDamage {
                            sequence: entry.seq,
                            cause: "unparseable-row".to_string(),
                        });
                    }
                    continue;
                }
                RowEnvelopeVerdict::Valid {
                    kind,
                    epoch: row_epoch,
                    seq: row_seq,
                    ..
                } => {
                    if damage.is_some() {
                        // Continue scanning past damage only to discover newer-version rows.
                        continue;
                    }
                    if row_seq != entry.seq || row_epoch != epoch {
                        damage = Some(JournalDamage {
                            sequence: entry.seq,
                            cause: "misnumbered-row".to_string(),
                        });
                        continue;
                    }
                    if entry.seq != expected_seq {
                        damage = Some(JournalDamage {
                            sequence: expected_seq,
                            cause: "sequence-gap".to_string(),
                        });
                        continue;
                    }
                    if !anchored {
                        if kind != "epoch" {
                            damage = Some(JournalDamage {
                                sequence: entry.seq,
                                cause: "no-epoch-row".to_string(),
                            });
                            continue;
                        }
                        anchored = true;
                        context_boundary = entry.seq;
                    } else if kind == "epoch" {
                        context_boundary = entry.seq;
                    }
                    last_sequence = entry.seq;
                    expected_seq = entry.seq + 1;
                }
            }
        }
        if page_len < EPOCH_ROW_PAGE_SIZE {
            break;
        }
        after_seq = page.last().map_or(after_seq, |r| r.seq);
    }

    if row_count == 0 && damage.is_none() {
        damage = Some(JournalDamage {
            sequence: FIRST_JOURNAL_SEQUENCE,
            cause: "no-epoch-row".to_string(),
        });
    }

    let context_epoch = journal_context_epoch(&epoch, context_boundary);
    Ok(JournalEpochVerification {
        exists: true,
        epoch: Some(epoch),
        context_epoch: Some(context_epoch),
        context_boundary,
        last_sequence,
        oldest_sequence: oldest_sequence.unwrap_or(1),
        row_count,
        newer,
        damage,
    })
}

/// Reads rows after a public context cursor, validating epoch/sequence bounds and projecting
/// the active context epoch onto returned rows (matching `readStoredJournalContextSince`).
pub fn read_journal_context_since(
    conn: &Connection,
    session_id: &str,
    cursor: &JournalCursor,
    limit: Option<i64>,
    oldest_sequence_override: Option<i64>,
) -> Result<JournalContextReadSince, HistoryError> {
    let verification = verify_journal_epoch(conn, session_id, None)?;
    if !verification.exists {
        return Ok(JournalContextReadSince {
            ok: false,
            reset: Some("epoch_changed".to_string()),
            rows: None,
            through: None,
            cursor: None,
        });
    }
    if verification.newer.is_some() {
        return Ok(JournalContextReadSince {
            ok: false,
            reset: Some("schema_unreadable".to_string()),
            rows: None,
            through: None,
            cursor: None,
        });
    }
    let physical_epoch = verification.epoch.unwrap_or_default();
    let context_epoch = verification
        .context_epoch
        .unwrap_or_else(|| physical_epoch.clone());
    let range = JournalCursorRange {
        epoch: context_epoch.clone(),
        last_sequence: verification.last_sequence,
        oldest_sequence: oldest_sequence_override.unwrap_or(verification.oldest_sequence),
    };

    let after_sequence = match resolve_journal_resume(&range, cursor) {
        JournalResume::Ok { after_sequence, .. } => after_sequence,
        JournalResume::Reset { reset, .. } => {
            return Ok(JournalContextReadSince {
                ok: false,
                reset: Some(reset),
                rows: None,
                through: None,
                cursor: None,
            });
        }
    };

    let stored = read_journal_rows_after(conn, session_id, &physical_epoch, after_sequence, limit)?;
    let mut parsed_rows: Vec<(i64, String, Value)> = Vec::with_capacity(stored.len());
    for entry in stored {
        match parse_journal_row_envelope(&entry.row_json, AGENT_SESSION_JOURNAL_SCHEMA_VERSION) {
            RowEnvelopeVerdict::Valid {
                kind, value, seq, ..
            } => {
                parsed_rows.push((seq, kind, value));
            }
            _ => break,
        }
    }

    let mut boundary = verification.context_boundary;
    for (seq, kind, _) in &parsed_rows {
        if kind == "epoch" && *seq > boundary {
            boundary = *seq;
        }
    }
    let projected_epoch = journal_context_epoch(&physical_epoch, boundary);
    let through = parsed_rows
        .last()
        .map_or(after_sequence, |(seq, _, _)| *seq);

    let projected: Vec<Value> = parsed_rows
        .into_iter()
        .map(|(_, _, mut val)| {
            if let Some(obj) = val.as_object_mut() {
                obj.insert("epoch".to_string(), Value::String(projected_epoch.clone()));
            }
            val
        })
        .collect();

    Ok(JournalContextReadSince {
        ok: true,
        reset: None,
        rows: Some(projected),
        through: Some(through),
        cursor: Some(JournalCursor {
            epoch: context_epoch,
            sequence: verification.last_sequence,
        }),
    })
}
