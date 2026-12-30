// Rust port of Antigravity local conversation SQLite database reader.
// Opens read-only with PRAGMA query_only = ON and one read transaction snapshot.

use crate::{
    UsageError,
    antigravity_models::{
        AntigravityDatabaseData, is_concrete_antigravity_model, remember_antigravity_model,
    },
    antigravity_protobuf::{
        AntigravityMetadata, TIMESTAMP_FIELDS, TRAJECTORY_FIELDS, decode_antigravity_metadata,
        decode_protobuf_fields, extract_antigravity_usage_candidates, nested_protobuf,
        protobuf_timestamp,
    },
};
use rusqlite::{Connection, OpenFlags, types::ValueRef};
use std::{
    collections::{BTreeMap, HashSet},
    path::Path,
    time::Duration,
};

struct ReadTransaction<'a>(&'a Connection);

impl Drop for ReadTransaction<'_> {
    fn drop(&mut self) {
        let _ = self.0.execute_batch("ROLLBACK");
    }
}

fn read_idx(value: ValueRef<'_>) -> Result<i64, UsageError> {
    match value {
        ValueRef::Integer(i) => Ok(i),
        ValueRef::Real(r) if r.is_finite() => Ok(r as i64),
        _ => Err(UsageError::InvalidEvent(
            "Invalid Antigravity metadata idx".into(),
        )),
    }
}

fn read_metadata_table(
    conn: &Connection,
    sql: &str,
    step: bool,
) -> Result<Vec<(i64, AntigravityMetadata)>, UsageError> {
    let mut stmt = conn.prepare(sql)?;
    let mut rows = stmt.query([])?;
    let mut entries = Vec::new();
    while let Some(row) = rows.next()? {
        let data_ref = row.get_ref(1)?;
        if step && matches!(data_ref, ValueRef::Null) {
            continue;
        }
        let idx = read_idx(row.get_ref(0)?)?;
        let ValueRef::Blob(blob) = data_ref else {
            return Err(UsageError::InvalidEvent(
                "Invalid Antigravity metadata blob".into(),
            ));
        };
        entries.push((idx, decode_antigravity_metadata(blob, step)?));
    }
    entries.sort_by_key(|(idx, _)| *idx);
    Ok(entries)
}

pub fn read_antigravity_database(
    path: &Path,
    session_id: &str,
    fallback_timestamp: f64,
) -> Result<Option<AntigravityDatabaseData>, UsageError> {
    let conn = Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    conn.busy_timeout(Duration::from_millis(100))?;
    conn.execute_batch("PRAGMA query_only = ON; BEGIN;")?;
    let _tx = ReadTransaction(&conn);

    let mut tables = HashSet::new();
    {
        let mut stmt = conn.prepare("SELECT name FROM sqlite_master WHERE type = 'table'")?;
        let mut rows = stmt.query([])?;
        while let Some(row) = rows.next()? {
            let name: String = row.get(0)?;
            tables.insert(name);
        }
    }
    if !tables.contains("gen_metadata") && !tables.contains("steps") {
        return Ok(None);
    }

    let generations = if tables.contains("gen_metadata") {
        read_metadata_table(
            &conn,
            "SELECT idx, data FROM gen_metadata ORDER BY rowid",
            false,
        )?
    } else {
        Vec::new()
    };

    let mut trajectory_timestamp: Option<f64> = None;
    if tables.contains("trajectory_metadata_blob") {
        let mut stmt = conn.prepare("SELECT data FROM trajectory_metadata_blob")?;
        let mut rows = stmt.query([])?;
        while let Some(row) = rows.next()? {
            if trajectory_timestamp.is_some() {
                break;
            }
            let ValueRef::Blob(blob) = row.get_ref(0)? else {
                return Err(UsageError::InvalidEvent(
                    "Invalid Antigravity metadata blob".into(),
                ));
            };
            let message = decode_protobuf_fields(blob, Some(TRAJECTORY_FIELDS))?;
            let nested = nested_protobuf(&message, 2, Some(TIMESTAMP_FIELDS))?;
            trajectory_timestamp = protobuf_timestamp(&nested);
        }
    }

    let steps = if tables.contains("steps") {
        read_metadata_table(
            &conn,
            "SELECT idx, metadata AS data FROM steps ORDER BY rowid",
            true,
        )?
    } else {
        Vec::new()
    };

    let mut models: BTreeMap<u64, Option<String>> = BTreeMap::new();
    for (_, entry) in generations.iter().chain(steps.iter()) {
        if entry.model_id > 0 && is_concrete_antigravity_model(&entry.model) {
            remember_antigravity_model(&mut models, entry.model_id, Some(&entry.model));
        }
    }

    let candidates = extract_antigravity_usage_candidates(
        session_id,
        &generations,
        &steps,
        trajectory_timestamp,
        fallback_timestamp,
    )?;

    Ok(Some(AntigravityDatabaseData {
        candidates,
        models: models.into_iter().collect(),
    }))
}
