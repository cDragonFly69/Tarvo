use crate::HistoryError;
use crate::search_index_schema::{
    COMPACTION_STARTED_KEY, DELETED_ROWS_KEY, ROWS_AT_COMPACTION_KEY, TOOL_PURGE_FLOOR_KEY,
    TOOL_PURGE_SCANNED_KEY, read_index_generation, record_index_maintenance,
};
use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;

pub const MIN_DELETED_ROWS: i64 = 50_000;
pub const MERGE_PAGES_PER_STEP: i64 = 64;
pub const RECLAIM_PAGES_PER_STEP: i64 = 2000;
pub const PACED_RECLAIM_PAGES_PER_STEP: i64 = 512;
pub const RETENTION_DELETE_ROWS_PER_STEP: i64 = 256;
pub const RECLAIM_FREE_PAGE_SHARE: f64 = 0.25;

#[derive(Debug, Clone, Serialize)]
pub struct CompactionResult {
    pub steps: usize,
    pub resumed: bool,
    pub completed: bool,
    #[serde(rename = "reclaimedPages")]
    pub reclaimed_pages: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct RetentionDeleteResult {
    #[serde(rename = "expiredFilesRemoved")]
    pub expired_files_removed: usize,
    #[serde(rename = "orphanedMessagesDeleted")]
    pub orphaned_messages_deleted: i64,
    #[serde(rename = "generation")]
    pub generation: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct ToolPurgeResult {
    #[serde(rename = "deletedRows")]
    pub deleted_rows: i64,
    #[serde(rename = "scannedThrough")]
    pub scanned_through: i64,
    pub compacted: bool,
    pub generation: i64,
}

pub fn record_session_search_deleted_rows(
    conn: &Connection,
    rows: i64,
) -> Result<(), HistoryError> {
    if rows > 0 {
        conn.execute(
            "INSERT INTO meta(key, value) VALUES (?, ?)
             ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + excluded.value",
            params![DELETED_ROWS_KEY, rows.to_string()],
        )?;
    }
    Ok(())
}

fn meta_integer(conn: &Connection, key: &str) -> Result<i64, HistoryError> {
    let raw: Option<String> = conn
        .query_row("SELECT value FROM meta WHERE key = ?", params![key], |row| {
            row.get(0)
        })
        .optional()?;
    Ok(raw
        .and_then(|v| v.parse::<i64>().ok())
        .filter(|v| *v > 0)
        .unwrap_or(0))
}

fn meta_non_negative_integer(conn: &Connection, key: &str) -> Result<Option<i64>, HistoryError> {
    let raw: Option<String> = conn
        .query_row("SELECT value FROM meta WHERE key = ?", params![key], |row| {
            row.get(0)
        })
        .optional()?;
    Ok(raw.and_then(|v| v.parse::<i64>().ok()).filter(|v| *v >= 0))
}

pub fn session_search_index_compaction_due(conn: &Connection) -> Result<bool, HistoryError> {
    let started: Option<i64> = conn
        .query_row(
            "SELECT 1 FROM meta WHERE key = ?",
            params![COMPACTION_STARTED_KEY],
            |row| row.get(0),
        )
        .optional()?;
    if started.is_some() {
        return Ok(true);
    }
    let deleted = meta_integer(conn, DELETED_ROWS_KEY)?;
    let rows_at_compaction = meta_integer(conn, ROWS_AT_COMPACTION_KEY)?;
    let threshold = MIN_DELETED_ROWS.max((rows_at_compaction + 1) / 2);
    // Exact float equivalence with TS `deleted >= Math.max(MIN_DELETED_ROWS, rows / 2)`
    Ok((deleted as f64) >= (MIN_DELETED_ROWS as f64).max((rows_at_compaction as f64) / 2.0)
        || deleted >= threshold)
}

pub fn compact_session_search_index(
    conn: &Connection,
    max_steps_override: Option<usize>,
) -> Result<CompactionResult, HistoryError> {
    let resumed = conn
        .query_row(
            "SELECT 1 FROM meta WHERE key = ?",
            params![COMPACTION_STARTED_KEY],
            |row| row.get::<_, i64>(0),
        )
        .optional()?
        .is_some();
    let deleted_at_start = meta_integer(
        conn,
        if resumed {
            COMPACTION_STARTED_KEY
        } else {
            DELETED_ROWS_KEY
        },
    )?;

    let page_count: i64 = conn.pragma_query_value(None, "page_count", |row| row.get(0))?;
    let default_max = ((2 * page_count) / MERGE_PAGES_PER_STEP + 16).max(16) as usize;
    let max_steps = max_steps_override.unwrap_or(default_max);

    let mut steps = 0usize;
    let mut completed = true;

    for step in 0..max_steps {
        let before: i64 = conn.query_row("SELECT total_changes()", [], |row| row.get(0))?;
        if step == 0 && !resumed {
            conn.execute_batch("BEGIN IMMEDIATE")?;
            let res = (|| -> Result<(), HistoryError> {
                conn.execute(
                    "INSERT INTO messages_fts(messages_fts, rank) VALUES('merge', ?)",
                    params![-MERGE_PAGES_PER_STEP],
                )?;
                conn.execute(
                    "INSERT OR REPLACE INTO meta(key, value) VALUES (?, ?)",
                    params![COMPACTION_STARTED_KEY, deleted_at_start.to_string()],
                )?;
                Ok(())
            })();
            match res {
                Ok(()) => conn.execute_batch("COMMIT")?,
                Err(err) => {
                    let _ = conn.execute_batch("ROLLBACK");
                    return Err(err);
                }
            }
        } else {
            conn.execute(
                "INSERT INTO messages_fts(messages_fts, rank) VALUES('merge', ?)",
                params![MERGE_PAGES_PER_STEP],
            )?;
        }
        steps += 1;
        let after: i64 = conn.query_row("SELECT total_changes()", [], |row| row.get(0))?;
        let merged = after - before >= 2;
        if !merged {
            break;
        }
        if step + 1 == max_steps && max_steps_override.is_some() {
            completed = false;
        }
    }

    if !completed {
        return Ok(CompactionResult {
            steps,
            resumed,
            completed: false,
            reclaimed_pages: 0,
        });
    }

    conn.execute_batch("BEGIN IMMEDIATE")?;
    let finish_res = (|| -> Result<(), HistoryError> {
        conn.execute(
            "UPDATE meta SET value = MAX(0, CAST(value AS INTEGER) - ?) WHERE key = ?",
            params![deleted_at_start, DELETED_ROWS_KEY],
        )?;
        conn.execute(
            "INSERT INTO meta(key, value) SELECT ?, COUNT(*) FROM messages WHERE true
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![ROWS_AT_COMPACTION_KEY],
        )?;
        conn.execute(
            "DELETE FROM meta WHERE key = ?",
            params![COMPACTION_STARTED_KEY],
        )?;
        Ok(())
    })();
    match finish_res {
        Ok(()) => conn.execute_batch("COMMIT")?,
        Err(err) => {
            let _ = conn.execute_batch("ROLLBACK");
            return Err(err);
        }
    }

    let reclaimed_pages = reclaim_session_search_free_pages(conn, PACED_RECLAIM_PAGES_PER_STEP)?;
    Ok(CompactionResult {
        steps,
        resumed,
        completed: true,
        reclaimed_pages,
    })
}

pub fn reclaim_session_search_free_pages(
    conn: &Connection,
    pages: i64,
) -> Result<i64, HistoryError> {
    let mut total_reclaimed = 0i64;
    let mut free: i64 = conn.pragma_query_value(None, "freelist_count", |row| row.get(0))?;
    while free > 0 {
        conn.execute_batch(&format!("PRAGMA incremental_vacuum({pages})"))?;
        let remaining: i64 = conn.pragma_query_value(None, "freelist_count", |row| row.get(0))?;
        if remaining >= free {
            break;
        }
        total_reclaimed += free - remaining;
        free = remaining;
    }
    Ok(total_reclaimed)
}

pub fn delete_search_messages(
    conn: &Connection,
    session_row_id: i64,
    limit: i64,
) -> Result<i64, HistoryError> {
    let mut stmt = conn.prepare("SELECT id FROM messages WHERE session_row_id = ? LIMIT ?")?;
    let ids: Vec<i64> = stmt
        .query_map(params![session_row_id, limit], |row| row.get(0))?
        .collect::<Result<Vec<_>, _>>()?;
    let mut del_fts = conn.prepare("DELETE FROM messages_fts WHERE rowid = ?")?;
    let mut del_msg = conn.prepare("DELETE FROM messages WHERE id = ?")?;
    for id in &ids {
        del_fts.execute(params![id])?;
        del_msg.execute(params![id])?;
    }
    Ok(ids.len() as i64)
}

fn maybe_reclaim_free_pages(conn: &Connection) -> Result<(), HistoryError> {
    let free: i64 = conn.pragma_query_value(None, "freelist_count", |row| row.get(0))?;
    let page_count: i64 = conn.pragma_query_value(None, "page_count", |row| row.get(0))?;
    if (free as f64) > (page_count as f64) * RECLAIM_FREE_PAGE_SHARE {
        conn.execute_batch(&format!("PRAGMA incremental_vacuum({RECLAIM_PAGES_PER_STEP})"))?;
    }
    Ok(())
}

pub fn drain_orphaned_session_messages(
    conn: &Connection,
    session_row_id: i64,
) -> Result<i64, HistoryError> {
    let mut total_deleted = 0i64;
    loop {
        conn.execute_batch("BEGIN IMMEDIATE")?;
        let deleted = (|| -> Result<i64, HistoryError> {
            let before = read_index_generation(conn)?;
            let n = delete_search_messages(conn, session_row_id, RETENTION_DELETE_ROWS_PER_STEP)?;
            record_session_search_deleted_rows(conn, n)?;
            record_index_maintenance(conn, before)?;
            Ok(n)
        })();
        match deleted {
            Ok(n) => {
                conn.execute_batch("COMMIT")?;
                total_deleted += n;
                maybe_reclaim_free_pages(conn)?;
                if n < RETENTION_DELETE_ROWS_PER_STEP {
                    break;
                }
            }
            Err(err) => {
                let _ = conn.execute_batch("ROLLBACK");
                return Err(err);
            }
        }
    }
    Ok(total_deleted)
}

pub fn drain_orphaned_messages(conn: &Connection) -> Result<i64, HistoryError> {
    let mut after = 0i64;
    let mut total_deleted = 0i64;
    loop {
        let owner: Option<i64> = conn
            .query_row(
                "SELECT MIN(session_row_id) FROM messages WHERE session_row_id > ?",
                params![after],
                |row| row.get(0),
            )
            .optional()?
            .flatten();
        let Some(owner_id) = owner else {
            break;
        };
        after = owner_id;
        let live: Option<i64> = conn
            .query_row(
                "SELECT id FROM sessions WHERE id = ?",
                params![after],
                |row| row.get(0),
            )
            .optional()?;
        if live.is_none() {
            total_deleted += drain_orphaned_session_messages(conn, after)?;
        }
    }
    maybe_reclaim_free_pages(conn)?;
    Ok(total_deleted)
}

struct ExpiredFile {
    path: String,
    mtime_ms: f64,
    row_id: i64,
}

fn expired_file_page(
    conn: &Connection,
    cutoff_ms: f64,
    after: Option<&ExpiredFile>,
) -> Result<Vec<ExpiredFile>, HistoryError> {
    if let Some(prev) = after {
        let mut page = Vec::new();
        {
            let mut stmt = conn.prepare(
                "SELECT path, mtime_ms, rowid FROM files
                 WHERE mtime_ms = ? AND rowid > ? ORDER BY rowid LIMIT ?",
            )?;
            let rows = stmt.query_map(
                params![prev.mtime_ms, prev.row_id, RETENTION_DELETE_ROWS_PER_STEP],
                |row| {
                    Ok(ExpiredFile {
                        path: row.get(0)?,
                        mtime_ms: row.get(1)?,
                        row_id: row.get(2)?,
                    })
                },
            )?;
            for r in rows {
                page.push(r?);
            }
        }
        if (page.len() as i64) < RETENTION_DELETE_ROWS_PER_STEP {
            let rem = RETENTION_DELETE_ROWS_PER_STEP - (page.len() as i64);
            let mut stmt = conn.prepare(
                "SELECT path, mtime_ms, rowid FROM files
                 WHERE mtime_ms > ? AND mtime_ms < ? ORDER BY mtime_ms, rowid LIMIT ?",
            )?;
            let rows = stmt.query_map(params![prev.mtime_ms, cutoff_ms, rem], |row| {
                Ok(ExpiredFile {
                    path: row.get(0)?,
                    mtime_ms: row.get(1)?,
                    row_id: row.get(2)?,
                })
            })?;
            for r in rows {
                page.push(r?);
            }
        }
        Ok(page)
    } else {
        let mut stmt = conn.prepare(
            "SELECT path, mtime_ms, rowid FROM files
             WHERE mtime_ms < ? ORDER BY mtime_ms, rowid LIMIT ?",
        )?;
        let rows = stmt.query_map(params![cutoff_ms, RETENTION_DELETE_ROWS_PER_STEP], |row| {
            Ok(ExpiredFile {
                path: row.get(0)?,
                mtime_ms: row.get(1)?,
                row_id: row.get(2)?,
            })
        })?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }
}

pub fn delete_expired_search_files(
    conn: &Connection,
    cutoff_ms: Option<f64>,
    reclaim: bool,
) -> Result<RetentionDeleteResult, HistoryError> {
    let mut expired_files_removed = 0usize;
    if let Some(cutoff) = cutoff_ms {
        let mut after: Option<ExpiredFile> = None;
        loop {
            let page = expired_file_page(conn, cutoff, after.as_ref())?;
            if page.is_empty() {
                break;
            }
            for item in &page {
                conn.execute_batch("BEGIN IMMEDIATE")?;
                let res = (|| -> Result<bool, HistoryError> {
                    let file: Option<Option<i64>> = conn
                        .query_row(
                            "SELECT session_row_id FROM files WHERE path = ? AND mtime_ms < ?",
                            params![item.path, cutoff],
                            |row| row.get(0),
                        )
                        .optional()?;
                    if let Some(session_row_id) = file {
                        if let Some(sid) = session_row_id {
                            conn.execute("DELETE FROM sessions WHERE id = ?", params![sid])?;
                        }
                        conn.execute("DELETE FROM files WHERE path = ?", params![item.path])?;
                        Ok(true)
                    } else {
                        Ok(false)
                    }
                })();
                match res {
                    Ok(removed) => {
                        conn.execute_batch("COMMIT")?;
                        if removed {
                            expired_files_removed += 1;
                        }
                    }
                    Err(err) => {
                        let _ = conn.execute_batch("ROLLBACK");
                        return Err(err);
                    }
                }
            }
            after = page.into_iter().last();
        }
    }

    let orphaned_messages_deleted = if reclaim {
        drain_orphaned_messages(conn)?
    } else {
        0
    };
    let generation = read_index_generation(conn)?;
    Ok(RetentionDeleteResult {
        expired_files_removed,
        orphaned_messages_deleted,
        generation,
    })
}

pub fn claim_tool_purge_start(conn: &Connection) -> Result<i64, HistoryError> {
    if meta_non_negative_integer(conn, TOOL_PURGE_FLOOR_KEY)?.is_none() {
        return Ok(meta_non_negative_integer(conn, TOOL_PURGE_SCANNED_KEY)?.unwrap_or(0));
    }
    conn.execute_batch("BEGIN IMMEDIATE")?;
    let res = (|| -> Result<i64, HistoryError> {
        let scanned = meta_non_negative_integer(conn, TOOL_PURGE_SCANNED_KEY)?.unwrap_or(0);
        let floor = meta_non_negative_integer(conn, TOOL_PURGE_FLOOR_KEY)?;
        let start = floor.map_or(scanned, |f| scanned.min(f));
        conn.execute(
            "INSERT INTO meta(key, value) VALUES (?, ?)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![TOOL_PURGE_SCANNED_KEY, start.to_string()],
        )?;
        conn.execute(
            "DELETE FROM meta WHERE key = ?",
            params![TOOL_PURGE_FLOOR_KEY],
        )?;
        Ok(start)
    })();
    match res {
        Ok(start) => {
            conn.execute_batch("COMMIT")?;
            Ok(start)
        }
        Err(err) => {
            let _ = conn.execute_batch("ROLLBACK");
            Err(err)
        }
    }
}

pub fn purge_tool_messages(conn: &Connection) -> Result<ToolPurgeResult, HistoryError> {
    let start = claim_tool_purge_start(conn)?;
    let mut cursor = start;
    let mut total_deleted = 0i64;

    loop {
        let first: Option<i64> = conn
            .query_row(
                "SELECT id FROM messages WHERE id > ? ORDER BY id LIMIT 1",
                params![cursor],
                |row| row.get(0),
            )
            .optional()?;
        let Some(first_id) = first else {
            break;
        };
        let next_cursor = first_id + 255;
        let ids: Vec<i64> = {
            let mut stmt = conn.prepare(
                "SELECT id FROM messages WHERE id > ? AND id <= ? AND role = 'tool' ORDER BY id",
            )?;
            let mapped = stmt.query_map(params![first_id - 1, next_cursor], |row| row.get(0))?;
            mapped.collect::<Result<Vec<_>, _>>()?
        };
        if !ids.is_empty() {
            conn.execute_batch("BEGIN IMMEDIATE")?;
            let res = (|| -> Result<i64, HistoryError> {
                let before = read_index_generation(conn)?;
                let mut del_fts = conn.prepare("DELETE FROM messages_fts WHERE rowid = ?")?;
                let mut del_msg =
                    conn.prepare("DELETE FROM messages WHERE id = ? AND role = 'tool'")?;
                let mut deleted = 0i64;
                for id in &ids {
                    if del_msg.execute(params![id])? > 0 {
                        del_fts.execute(params![id])?;
                        deleted += 1;
                    }
                }
                record_session_search_deleted_rows(conn, deleted)?;
                if deleted > 0 {
                    conn.execute(
                        "INSERT INTO meta(key, value) VALUES ('index_generation', '1')
                         ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + 1",
                        [],
                    )?;
                }
                record_index_maintenance(conn, before)?;
                Ok(deleted)
            })();
            match res {
                Ok(deleted) => {
                    conn.execute_batch("COMMIT")?;
                    total_deleted += deleted;
                }
                Err(err) => {
                    let _ = conn.execute_batch("ROLLBACK");
                    return Err(err);
                }
            }
        }
        cursor = next_cursor;
    }

    if cursor > start {
        conn.execute(
            "INSERT INTO meta(key, value) VALUES (?, ?)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![TOOL_PURGE_SCANNED_KEY, cursor.to_string()],
        )?;
    }

    let mut compacted = false;
    if total_deleted > 0 {
        let mut pages = -MERGE_PAGES_PER_STEP;
        loop {
            let before: i64 = conn.query_row("SELECT total_changes()", [], |row| row.get(0))?;
            conn.execute(
                "INSERT INTO messages_fts(messages_fts, rank) VALUES('merge', ?)",
                params![pages],
            )?;
            let after: i64 = conn.query_row("SELECT total_changes()", [], |row| row.get(0))?;
            if after - before < 2 {
                break;
            }
            pages = MERGE_PAGES_PER_STEP;
        }
        reclaim_session_search_free_pages(conn, RECLAIM_PAGES_PER_STEP)?;
        compacted = true;
    }

    Ok(ToolPurgeResult {
        deleted_rows: total_deleted,
        scanned_through: cursor,
        compacted,
        generation: read_index_generation(conn)?,
    })
}
