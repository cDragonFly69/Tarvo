use crate::HistoryError;
use crate::journal_epoch::{
    RowEnvelopeVerdict, parse_journal_row_envelope, read_journal_session_epoch,
};
use crate::journal_types::{
    AGENT_SESSION_JOURNAL_SCHEMA_VERSION, JOURNAL_BUSY_TIMEOUT_MS,
    JOURNAL_DB_OLDEST_RELEASED_VERSION, JOURNAL_DB_SCHEMA_VERSION, JOURNAL_SIZE_LIMIT_BYTES,
    JournalCompactionStateResult, JournalDomainRetiredResult, JournalPageReclaimResult,
    JournalReplaceEpochResult, JournalRowInsertInput,
};
use rusqlite::{Connection, OpenFlags, OptionalExtension, params};
use serde_json::Value;
use std::path::Path;
use std::time::Instant;

const DELETED_CHAT_KEY_PREFIX: &str = "chat.deleted:";
const DELETED_CHAT_KEY_UPPER: &str = "chat.deleted;";
const RETIRED_PAGE_BYTES: i64 = 1024 * 1024;
const RETIRED_PAGE_MAX_ROWS: usize = 50;
const RETIRED_PAGE_MAX_MS: u128 = 8;

const CREATE_JOURNAL_TABLES_SQL: &str = r#"
CREATE TABLE IF NOT EXISTS journal_rows (
  session_id TEXT    NOT NULL,
  epoch      TEXT    NOT NULL,
  seq        INTEGER NOT NULL,
  ts         INTEGER NOT NULL,
  row_json   TEXT    NOT NULL,
  PRIMARY KEY (session_id, epoch, seq)
);
CREATE TABLE IF NOT EXISTS journal_sessions (
  session_id   TEXT PRIMARY KEY,
  workspace_id TEXT    NOT NULL,
  epoch        TEXT    NOT NULL
);
CREATE TABLE IF NOT EXISTS journal_repairs (
  session_id   TEXT PRIMARY KEY,
  epoch        TEXT    NOT NULL,
  content_from INTEGER NOT NULL,
  repaired_at  INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS journal_imports (
  session_id TEXT PRIMARY KEY,
  epoch      TEXT    NOT NULL,
  tip        INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS journal_set_aside (
  session_id TEXT PRIMARY KEY,
  epoch      TEXT    NOT NULL,
  tip        INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS agent_session_records (
  session_id  TEXT PRIMARY KEY,
  record_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS agent_session_operations (
  operation_key TEXT PRIMARY KEY,
  row_json      TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS agent_session_retired_claim_keys (
  key_id     TEXT PRIMARY KEY,
  retired_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS agent_session_tabs (
  tab_id     TEXT PRIMARY KEY,
  session_id TEXT    NOT NULL,
  position   INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS agent_session_store_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
"#;

struct EpochTableSpec {
    name: &'static str,
    keys: &'static [&'static str],
    payload: &'static [&'static str],
}

const JOURNAL_EPOCH_TABLES: &[EpochTableSpec] = &[
    EpochTableSpec {
        name: "journal_items",
        keys: &["item_id"],
        payload: &[
            "payload_json",
            "original_stop_note_json",
            "wire_json",
            "detail_json",
            "outline_source_json",
            "output_blob",
        ],
    },
    EpochTableSpec {
        name: "journal_outline_cache",
        keys: &[],
        payload: &["outline_json"],
    },
    EpochTableSpec {
        name: "journal_item_subagent_names",
        keys: &["subagent_id", "item_id"],
        payload: &[],
    },
    EpochTableSpec {
        name: "journal_item_tombstones",
        keys: &["item_id"],
        payload: &[],
    },
    EpochTableSpec {
        name: "journal_removed_turns",
        keys: &["turn_id"],
        payload: &[],
    },
    EpochTableSpec {
        name: "journal_item_aliases",
        keys: &["provider_item_id"],
        payload: &["echo_json"],
    },
    EpochTableSpec {
        name: "journal_submission_attempts",
        keys: &["message_id", "attempt_sequence", "attempt_index"],
        payload: &["payload_json"],
    },
    EpochTableSpec {
        name: "journal_send_receipts",
        keys: &["message_id"],
        payload: &["payload_json"],
    },
    EpochTableSpec {
        name: "journal_settlements",
        keys: &["settlement_id"],
        payload: &[],
    },
    EpochTableSpec {
        name: "journal_input_end_observations",
        keys: &["source_item_key"],
        payload: &["observation_json"],
    },
    EpochTableSpec {
        name: "journal_queue_cards",
        keys: &["message_id"],
        payload: &["payload_json"],
    },
    EpochTableSpec {
        name: "journal_queue_clear_members",
        keys: &["message_id"],
        payload: &[],
    },
    EpochTableSpec {
        name: "journal_edit_leases",
        keys: &["owner_id", "caller_key", "edit_id"],
        payload: &[],
    },
    EpochTableSpec {
        name: "journal_provider_activity",
        keys: &["fence"],
        payload: &[],
    },
    EpochTableSpec {
        name: "journal_events",
        keys: &["sequence"],
        payload: &["changes_json"],
    },
];

pub struct JournalStore {
    conn: Connection,
    read_only: bool,
}

impl JournalStore {
    /// Opens a journal SQLite database with strict schema version protection:
    /// - `user_version > 4` opens strictly read-only without executing WAL/DDL mutations
    /// - `0 < user_version < 3` is rejected as an unreleased schema
    /// - `user_version == 0` initializes tables and pragmas atomically
    pub fn open(path: &Path) -> Result<Self, HistoryError> {
        let is_memory = path.to_str() == Some(":memory:");
        if !is_memory
            && let Some(parent) = path.parent()
            && !parent.as_os_str().is_empty()
        {
            std::fs::create_dir_all(parent)?;
        }

        let probe = if is_memory {
            Connection::open_in_memory()?
        } else {
            Connection::open_with_flags(
                path,
                OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE,
            )?
        };
        let stored: i64 = probe.pragma_query_value(None, "user_version", |row| row.get(0))?;

        if stored > JOURNAL_DB_SCHEMA_VERSION {
            drop(probe);
            let ro = if is_memory {
                return Err(HistoryError::Invalid(
                    "In-memory database cannot reopen read-only for newer schema".to_string(),
                ));
            } else {
                Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?
            };
            ro.pragma_update(None, "query_only", true)?;
            return Ok(Self {
                conn: ro,
                read_only: true,
            });
        }

        if stored != 0 && stored < JOURNAL_DB_OLDEST_RELEASED_VERSION {
            return Err(HistoryError::Invalid(format!(
                "chat journal {} uses unreleased schema {}, written by an unreleased development build of Tavro",
                path.display(),
                stored
            )));
        }

        if stored == 0 {
            probe.pragma_update(None, "auto_vacuum", "INCREMENTAL")?;
        }
        probe.pragma_update(None, "journal_mode", "WAL")?;
        probe.pragma_update(None, "busy_timeout", JOURNAL_BUSY_TIMEOUT_MS)?;
        probe.pragma_update(None, "foreign_keys", true)?;
        probe.pragma_update(None, "synchronous", "NORMAL")?;
        probe.pragma_update(None, "checkpoint_fullfsync", true)?;
        probe.pragma_update(None, "journal_size_limit", JOURNAL_SIZE_LIMIT_BYTES)?;

        if stored < JOURNAL_DB_SCHEMA_VERSION {
            probe.execute_batch("BEGIN IMMEDIATE")?;
            let mig = (|| -> Result<(), HistoryError> {
                probe.execute_batch(CREATE_JOURNAL_TABLES_SQL)?;
                probe.pragma_update(None, "user_version", JOURNAL_DB_SCHEMA_VERSION)?;
                Ok(())
            })();
            match mig {
                Ok(()) => probe.execute_batch("COMMIT")?,
                Err(err) => {
                    let _ = probe.execute_batch("ROLLBACK");
                    return Err(err);
                }
            }
        }

        Ok(Self {
            conn: probe,
            read_only: false,
        })
    }

    pub fn connection(&self) -> &Connection {
        &self.conn
    }

    pub fn is_read_only(&self) -> bool {
        self.read_only
    }

    fn require_writable(&self) -> Result<(), HistoryError> {
        if self.read_only {
            return Err(HistoryError::Invalid(
                "journal_read_only: database uses a newer schema version and is read-only"
                    .to_string(),
            ));
        }
        Ok(())
    }

    pub fn publish_session_epoch(
        &self,
        session_id: &str,
        workspace_id: &str,
        epoch: &str,
    ) -> Result<(), HistoryError> {
        self.require_writable()?;
        self.conn.execute(
            "INSERT INTO journal_sessions (session_id, workspace_id, epoch)
             VALUES (?, ?, ?)
             ON CONFLICT(session_id) DO UPDATE SET
               workspace_id = excluded.workspace_id, epoch = excluded.epoch",
            params![session_id, workspace_id, epoch],
        )?;
        Ok(())
    }

    pub fn insert_row(
        &self,
        session_id: &str,
        input: &JournalRowInsertInput,
    ) -> Result<usize, HistoryError> {
        self.require_writable()?;
        validate_row_read_back(session_id, input)?;
        let saved_at = input.saved_at.unwrap_or(input.ts);
        self.conn.execute(
            "INSERT INTO journal_rows (session_id, epoch, seq, ts, row_json)
             VALUES (?, ?, ?, ?, ?)",
            params![session_id, input.epoch, input.seq, saved_at, input.row_json],
        )?;
        Ok(input.row_json.len())
    }

    pub fn insert_rows_batch(
        &self,
        session_id: &str,
        rows: &[JournalRowInsertInput],
    ) -> Result<(usize, usize), HistoryError> {
        self.require_writable()?;
        for row in rows {
            validate_row_read_back(session_id, row)?;
        }
        self.conn.execute_batch("BEGIN IMMEDIATE")?;
        let res = (|| -> Result<(usize, usize), HistoryError> {
            let mut stmt = self.conn.prepare(
                "INSERT INTO journal_rows (session_id, epoch, seq, ts, row_json)
                 VALUES (?, ?, ?, ?, ?)",
            )?;
            let mut total_bytes = 0usize;
            for row in rows {
                let saved_at = row.saved_at.unwrap_or(row.ts);
                stmt.execute(params![
                    session_id,
                    row.epoch,
                    row.seq,
                    saved_at,
                    row.row_json
                ])?;
                total_bytes += row.row_json.len();
            }
            Ok((rows.len(), total_bytes))
        })();
        match res {
            Ok(summary) => {
                self.conn.execute_batch("COMMIT")?;
                Ok(summary)
            }
            Err(err) => {
                let _ = self.conn.execute_batch("ROLLBACK");
                Err(err)
            }
        }
    }

    pub fn replace_epoch_atomic(
        &self,
        session_id: &str,
        workspace_id: &str,
        new_epoch: &str,
        rows: &[JournalRowInsertInput],
        delete_previous_epoch: bool,
    ) -> Result<JournalReplaceEpochResult, HistoryError> {
        self.require_writable()?;
        for row in rows {
            if row.epoch != new_epoch {
                return Err(HistoryError::Invalid(format!(
                    "journal_row_rejected: row epoch '{}' does not match replacement epoch '{}'",
                    row.epoch, new_epoch
                )));
            }
            validate_row_read_back(session_id, row)?;
        }

        self.conn.execute_batch("BEGIN IMMEDIATE")?;
        let res = (|| -> Result<JournalReplaceEpochResult, HistoryError> {
            let previous_epoch = read_journal_session_epoch(&self.conn, session_id)?;
            let mut stmt = self.conn.prepare(
                "INSERT INTO journal_rows (session_id, epoch, seq, ts, row_json)
                 VALUES (?, ?, ?, ?, ?)",
            )?;
            let mut bytes_written = 0usize;
            for row in rows {
                let saved_at = row.saved_at.unwrap_or(row.ts);
                stmt.execute(params![
                    session_id,
                    row.epoch,
                    row.seq,
                    saved_at,
                    row.row_json
                ])?;
                bytes_written += row.row_json.len();
            }
            self.conn.execute(
                "INSERT INTO journal_sessions (session_id, workspace_id, epoch)
                 VALUES (?, ?, ?)
                 ON CONFLICT(session_id) DO UPDATE SET
                   workspace_id = excluded.workspace_id, epoch = excluded.epoch",
                params![session_id, workspace_id, new_epoch],
            )?;
            let previous_rows_deleted = if delete_previous_epoch {
                if let Some(prev) = previous_epoch.as_deref()
                    && prev != new_epoch
                {
                    self.conn.execute(
                        "DELETE FROM journal_rows WHERE session_id = ? AND epoch = ?",
                        params![session_id, prev],
                    )?
                } else {
                    0
                }
            } else {
                0
            };
            Ok(JournalReplaceEpochResult {
                previous_epoch,
                epoch: new_epoch.to_string(),
                rows_inserted: rows.len(),
                bytes_written,
                previous_rows_deleted,
            })
        })();
        match res {
            Ok(summary) => {
                self.conn.execute_batch("COMMIT")?;
                Ok(summary)
            }
            Err(err) => {
                let _ = self.conn.execute_batch("ROLLBACK");
                Err(err)
            }
        }
    }

    pub fn delete_epoch_rows(&self, session_id: &str, epoch: &str) -> Result<usize, HistoryError> {
        self.require_writable()?;
        Ok(self.conn.execute(
            "DELETE FROM journal_rows WHERE session_id = ? AND epoch = ?",
            params![session_id, epoch],
        )?)
    }

    /// Exact port of `pruneJournalWriterOperations`:
    /// scans up to 128 readable expired rows in `(expires_at, operation_key)` order without
    /// hiding readable expired rows behind unknown schemas.
    pub fn prune_expired_operations(&self, now: i64) -> Result<Vec<String>, HistoryError> {
        self.require_writable()?;
        let has_expires_col = table_has_column(&self.conn, "agent_session_operations", "expires_at")?;
        let mut keys: Vec<String> = Vec::new();
        let mut after: Option<(i64, String)> = None;

        while keys.len() < 128 {
            let rows: Vec<(String, String, i64)> = if has_expires_col {
                if let Some((after_exp, ref after_key)) = after {
                    let mut stmt = self.conn.prepare(
                        "SELECT operation_key, row_json, expires_at FROM agent_session_operations
                         WHERE expires_at <= ? AND (expires_at, operation_key) > (?, ?)
                         ORDER BY expires_at, operation_key LIMIT 128",
                    )?;
                    let mapped = stmt.query_map(params![now, after_exp, after_key], |row| {
                        Ok((row.get(0)?, row.get(1)?, row.get(2)?))
                    })?;
                    mapped.collect::<Result<Vec<_>, _>>()?
                } else {
                    let mut stmt = self.conn.prepare(
                        "SELECT operation_key, row_json, expires_at FROM agent_session_operations
                         WHERE expires_at <= ?
                         ORDER BY expires_at, operation_key LIMIT 128",
                    )?;
                    let mapped = stmt.query_map(params![now], |row| {
                        Ok((row.get(0)?, row.get(1)?, row.get(2)?))
                    })?;
                    mapped.collect::<Result<Vec<_>, _>>()?
                }
            } else {
                // Legacy table without virtual expires_at column: extract via json_extract.
                if let Some((after_exp, ref after_key)) = after {
                    let mut stmt = self.conn.prepare(
                        "SELECT operation_key, row_json,
                                CASE WHEN json_valid(row_json) THEN json_extract(row_json, '$.expiresAt') END AS exp
                         FROM agent_session_operations
                         WHERE exp <= ? AND (exp, operation_key) > (?, ?)
                         ORDER BY exp, operation_key LIMIT 128",
                    )?;
                    let mapped = stmt.query_map(params![now, after_exp, after_key], |row| {
                        Ok((row.get(0)?, row.get(1)?, row.get(2)?))
                    })?;
                    mapped.collect::<Result<Vec<_>, _>>()?
                } else {
                    let mut stmt = self.conn.prepare(
                        "SELECT operation_key, row_json,
                                CASE WHEN json_valid(row_json) THEN json_extract(row_json, '$.expiresAt') END AS exp
                         FROM agent_session_operations
                         WHERE exp <= ?
                         ORDER BY exp, operation_key LIMIT 128",
                    )?;
                    let mapped = stmt.query_map(params![now], |row| {
                        Ok((row.get(0)?, row.get(1)?, row.get(2)?))
                    })?;
                    mapped.collect::<Result<Vec<_>, _>>()?
                }
            };

            let fetched = rows.len();
            for (key, row_json, expires_at) in rows {
                after = Some((expires_at, key.clone()));
                if let Ok(parsed) = serde_json::from_str::<Value>(&row_json)
                    && is_readable_operation_row(&key, &parsed)
                {
                    keys.push(key);
                    if keys.len() == 128 {
                        break;
                    }
                }
            }
            if fetched < 128 {
                break;
            }
        }

        if !keys.is_empty() {
            let keys_json = serde_json::to_string(&keys)?;
            self.conn.execute(
                "DELETE FROM agent_session_operations
                 WHERE operation_key IN (SELECT value FROM json_each(?))",
                params![keys_json],
            )?;
        }
        Ok(keys)
    }

    /// Exact port of `pruneJournalDomainRetiredPage`: prunes retired-epoch rows across
    /// all 15 `JOURNAL_EPOCH_TABLES` within the 50-row / 1 MiB / 8 ms budget.
    pub fn prune_domain_retired_page(
        &self,
        session_id: &str,
        expected_epoch: Option<&str>,
        generation: i64,
        held_epochs: &[String],
    ) -> Result<JournalDomainRetiredResult, HistoryError> {
        self.require_writable()?;
        let head_epoch: Option<String> = self
            .conn
            .query_row(
                "SELECT epoch FROM journal_chat_state WHERE session_id = ? AND epoch IS NOT NULL",
                params![session_id],
                |row| row.get(0),
            )
            .optional()?;
        let Some(head) = head_epoch else {
            settle_retire_pending_if_exists(&self.conn, session_id, generation)?;
            return Ok(JournalDomainRetiredResult {
                kind: "domain-retired".to_string(),
                deleted: 0,
                more: false,
            });
        };
        if expected_epoch != Some(head.as_str()) {
            return Ok(JournalDomainRetiredResult {
                kind: "domain-retired".to_string(),
                deleted: 0,
                more: false,
            });
        }

        let held_json = serde_json::to_string(held_epochs)?;
        let started = Instant::now();
        let mut deleted = 0usize;
        let mut bytes = 0i64;

        for spec in JOURNAL_EPOCH_TABLES {
            if !table_exists(&self.conn, spec.name)? {
                continue;
            }
            let mut columns: Vec<&str> = vec!["session_id", "epoch"];
            columns.extend_from_slice(spec.keys);

            let mut size_terms: Vec<String> = columns
                .iter()
                .map(|c| format!("COALESCE(octet_length({c}),0)"))
                .collect();
            for p in spec.payload {
                if table_has_column(&self.conn, spec.name, p)? {
                    size_terms.push(format!("COALESCE(octet_length({p}),0)"));
                }
            }
            let sizes_expr = size_terms.join("+");
            let col_list = columns.join(",");
            let where_delete = columns
                .iter()
                .map(|c| format!("{c}=?"))
                .collect::<Vec<_>>()
                .join(" AND ");
            let delete_sql = format!("DELETE FROM {} WHERE {where_delete}", spec.name);
            let mut del_stmt = self.conn.prepare(&delete_sql)?;

            for cmp in ["<", ">"] {
                let remaining = (RETIRED_PAGE_MAX_ROWS.saturating_sub(deleted)) as i64;
                if remaining <= 0 {
                    return Ok(JournalDomainRetiredResult {
                        kind: "domain-retired".to_string(),
                        deleted,
                        more: true,
                    });
                }
                let select_sql = format!(
                    "SELECT {col_list}, {sizes_expr} AS work_bytes FROM {}
                     WHERE session_id=? AND epoch{cmp}? AND epoch NOT IN (SELECT value FROM json_each(?))
                     LIMIT ?",
                    spec.name
                );
                let mut sel_stmt = self.conn.prepare(&select_sql)?;
                let col_count = columns.len();
                let fetched: Vec<(Vec<rusqlite::types::Value>, i64)> = sel_stmt
                    .query_map(params![session_id, head, held_json, remaining], |row| {
                        let mut vals = Vec::with_capacity(col_count);
                        for idx in 0..col_count {
                            vals.push(row.get::<_, rusqlite::types::Value>(idx)?);
                        }
                        let work_bytes: i64 = row.get(col_count)?;
                        Ok((vals, work_bytes))
                    })?
                    .collect::<Result<Vec<_>, _>>()?;

                for (vals, work_bytes) in fetched {
                    if deleted > 0 && bytes + work_bytes > RETIRED_PAGE_BYTES {
                        return Ok(JournalDomainRetiredResult {
                            kind: "domain-retired".to_string(),
                            deleted,
                            more: true,
                        });
                    }
                    let changed = del_stmt.execute(rusqlite::params_from_iter(vals.iter()))?;
                    deleted += changed;
                    bytes += work_bytes;
                    if deleted >= RETIRED_PAGE_MAX_ROWS
                        || bytes >= RETIRED_PAGE_BYTES
                        || started.elapsed().as_millis() >= RETIRED_PAGE_MAX_MS
                    {
                        return Ok(JournalDomainRetiredResult {
                            kind: "domain-retired".to_string(),
                            deleted,
                            more: true,
                        });
                    }
                }
            }
        }

        if held_epochs.is_empty() {
            settle_retire_pending_if_exists(&self.conn, session_id, generation)?;
        }
        Ok(JournalDomainRetiredResult {
            kind: "domain-retired".to_string(),
            deleted,
            more: false,
        })
    }

    pub fn reclaim_domain_page(&self) -> Result<JournalPageReclaimResult, HistoryError> {
        self.require_writable()?;
        let free: i64 = self
            .conn
            .pragma_query_value(None, "freelist_count", |row| row.get(0))?;
        if free > 0 {
            self.conn.execute_batch("PRAGMA incremental_vacuum(1)")?;
        }
        Ok(JournalPageReclaimResult {
            kind: "page-reclaim".to_string(),
            more: free > 1,
        })
    }

    pub fn compaction_state(&self) -> Result<JournalCompactionStateResult, HistoryError> {
        if !table_exists(&self.conn, "journal_maintenance")? {
            return Ok(JournalCompactionStateResult {
                kind: "compaction-state".to_string(),
                completed_at: None,
            });
        }
        let completed_at: Option<i64> = self
            .conn
            .query_row(
                "SELECT compacted_at FROM journal_maintenance WHERE id = 1",
                [],
                |row| row.get(0),
            )
            .optional()?;
        Ok(JournalCompactionStateResult {
            kind: "compaction-state".to_string(),
            completed_at,
        })
    }

    pub fn complete_compaction(
        &self,
        now: i64,
    ) -> Result<JournalCompactionStateResult, HistoryError> {
        self.require_writable()?;
        self.conn.execute(
            "CREATE TABLE IF NOT EXISTS journal_maintenance (
               id INTEGER PRIMARY KEY CHECK (id = 1),
               compacted_at INTEGER NOT NULL
             )",
            [],
        )?;
        self.conn.execute(
            "INSERT INTO journal_maintenance(id, compacted_at) VALUES(1, ?)
             ON CONFLICT(id) DO UPDATE SET compacted_at = excluded.compacted_at",
            params![now],
        )?;
        Ok(JournalCompactionStateResult {
            kind: "compaction-state".to_string(),
            completed_at: Some(now),
        })
    }

    pub fn write_deleted_chat(&self, chat: &Value) -> Result<(), HistoryError> {
        self.require_writable()?;
        if !is_valid_deleted_chat(chat) {
            return Err(HistoryError::Invalid(
                "Invalid deleted chat tombstone payload".to_string(),
            ));
        }
        let chat_id = chat
            .get("chatId")
            .and_then(Value::as_str)
            .ok_or_else(|| HistoryError::Invalid("Missing chatId".to_string()))?;
        let key = format!("{DELETED_CHAT_KEY_PREFIX}{chat_id}");
        let serialized = serde_json::to_string(chat)?;
        self.conn.execute(
            "INSERT OR REPLACE INTO agent_session_store_meta (key, value) VALUES (?, ?)",
            params![key, serialized],
        )?;
        Ok(())
    }

    pub fn read_deleted_chats(&self) -> Result<Vec<Value>, HistoryError> {
        if !table_exists(&self.conn, "agent_session_store_meta")? {
            return Ok(Vec::new());
        }
        let mut stmt = self.conn.prepare(
            "SELECT value FROM agent_session_store_meta WHERE key >= ?1 AND key < ?2",
        )?;
        let rows = stmt.query_map(params![DELETED_CHAT_KEY_PREFIX, DELETED_CHAT_KEY_UPPER], |row| {
            row.get::<_, String>(0)
        })?;
        let mut out = Vec::new();
        for raw in rows {
            if let Ok(parsed) = serde_json::from_str::<Value>(&raw?)
                && is_valid_deleted_chat(&parsed)
            {
                out.push(parsed);
            }
        }
        Ok(out)
    }
}

fn validate_row_read_back(
    session_id: &str,
    input: &JournalRowInsertInput,
) -> Result<(), HistoryError> {
    match parse_journal_row_envelope(&input.row_json, AGENT_SESSION_JOURNAL_SCHEMA_VERSION) {
        RowEnvelopeVerdict::Valid { seq, epoch, .. }
            if seq == input.seq && epoch == input.epoch =>
        {
            Ok(())
        }
        _ => Err(HistoryError::Invalid(format!(
            "journal_row_rejected: the row for {session_id} at seq {} would not read back, so it was not written",
            input.seq
        ))),
    }
}

fn is_valid_deleted_chat(value: &Value) -> bool {
    let Some(obj) = value.as_object() else {
        return false;
    };
    let Some(chat_id) = obj.get("chatId").and_then(Value::as_str) else {
        return false;
    };
    if chat_id.is_empty() {
        return false;
    }
    let Some(session_ids) = obj.get("sessionIds").and_then(Value::as_array) else {
        return false;
    };
    if !session_ids.iter().all(|v| v.is_string()) {
        return false;
    }
    let Some(conversations) = obj.get("conversations").and_then(Value::as_array) else {
        return false;
    };
    conversations.iter().all(|entry| {
        entry.as_object().is_some_and(|m| {
            m.get("provider").and_then(Value::as_str).is_some()
                && m.get("providerSessionId").and_then(Value::as_str).is_some()
        })
    })
}

fn is_readable_operation_row(key: &str, value: &Value) -> bool {
    let Some(obj) = value.as_object() else {
        return false;
    };
    let Some(caller_key) = obj.get("callerKey").and_then(Value::as_str) else {
        return false;
    };
    let Some(operation_id) = obj.get("operationId").and_then(Value::as_str) else {
        return false;
    };
    if caller_key.is_empty() || operation_id.is_empty() {
        return false;
    }
    if key != format!("{caller_key}\0{operation_id}") {
        return false;
    }
    let Some(fingerprint) = obj.get("fingerprint").and_then(Value::as_str) else {
        return false;
    };
    if fingerprint.is_empty() {
        return false;
    }
    if obj.get("operationTimestamp").and_then(Value::as_i64).is_none()
        || obj.get("recordedAt").and_then(Value::as_i64).is_none()
        || obj.get("expiresAt").and_then(Value::as_i64).is_none()
    {
        return false;
    }
    let Some(outcome) = obj.get("outcome").and_then(Value::as_object) else {
        return false;
    };
    match outcome.get("status").and_then(Value::as_str) {
        Some("pending") | Some("unknown") => true,
        Some("succeeded") => outcome.get("sessionId").and_then(Value::as_str).is_some(),
        Some("failed") => outcome
            .get("code")
            .and_then(Value::as_str)
            .is_some_and(|c| !c.is_empty()),
        _ => false,
    }
}

fn table_exists(conn: &Connection, table: &str) -> Result<bool, HistoryError> {
    let found: Option<i64> = conn
        .query_row(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?",
            params![table],
            |row| row.get(0),
        )
        .optional()?;
    Ok(found.is_some())
}

fn table_has_column(conn: &Connection, table: &str, col: &str) -> Result<bool, HistoryError> {
    let mut stmt = conn.prepare(&format!("PRAGMA table_info({table})"))?;
    let rows = stmt.query_map([], |row| row.get::<_, String>(1))?;
    for name in rows {
        if name? == col {
            return Ok(true);
        }
    }
    Ok(false)
}

fn settle_retire_pending_if_exists(
    conn: &Connection,
    session_id: &str,
    generation: i64,
) -> Result<(), HistoryError> {
    if table_exists(conn, "journal_retire_pending")? {
        conn.execute(
            "DELETE FROM journal_retire_pending WHERE session_id = ? AND generation = ?",
            params![session_id, generation],
        )?;
    }
    Ok(())
}
