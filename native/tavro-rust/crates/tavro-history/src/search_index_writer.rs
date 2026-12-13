use crate::HistoryError;
use crate::search_index_compaction::{
    CompactionResult, RetentionDeleteResult, ToolPurgeResult, compact_session_search_index,
    delete_expired_search_files, delete_search_messages, drain_orphaned_messages,
    drain_orphaned_session_messages, purge_tool_messages, reclaim_session_search_free_pages,
    record_session_search_deleted_rows, session_search_index_compaction_due,
};
use crate::search_index_schema::{
    PARTIAL_FILE_CURSOR, open_session_search_database, read_index_content_revision,
    read_index_generation, read_index_incarnation,
};
use crate::search_index_text::{
    SessionContentHash, TranscriptMessage, cwd_key, fold_content_hash, identifier_shadow_text,
    search_message_rows,
};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use std::path::Path;

pub const SESSION_SEARCH_COMMIT_CHARS: usize = 32 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SessionSearchFileIdentity {
    pub dev: f64,
    pub ino: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionSearchIndexedFile {
    #[serde(rename = "byteOffset")]
    pub byte_offset: Option<i64>,
    #[serde(rename = "mtimeMs")]
    pub mtime_ms: f64,
    #[serde(rename = "sizeBytes")]
    pub size_bytes: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionSearchResumableCursor {
    #[serde(rename = "byteOffset")]
    pub byte_offset: i64,
    #[serde(rename = "prefixHash")]
    pub prefix_hash: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionCandidateFile {
    pub path: String,
    #[serde(rename = "mtimeMs")]
    pub mtime_ms: f64,
    #[serde(rename = "modifiedAt", default)]
    pub modified_at: Option<String>,
    #[serde(rename = "sizeBytes", default)]
    pub size_bytes: Option<i64>,
    #[serde(default)]
    pub dev: Option<f64>,
    #[serde(default)]
    pub ino: Option<f64>,
}

impl SessionCandidateFile {
    pub fn identity(&self) -> Option<SessionSearchFileIdentity> {
        match (self.dev, self.ino) {
            (Some(dev), Some(ino)) if dev.is_finite() && ino.is_finite() => {
                Some(SessionSearchFileIdentity { dev, ino })
            }
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionFileCandidate {
    pub agent: String,
    pub file: SessionCandidateFile,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranscriptSessionIdentity {
    #[serde(rename = "sessionId")]
    pub session_id: String,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub cwd: Option<String>,
    #[serde(rename = "createdAt", default)]
    pub created_at: Option<String>,
    #[serde(rename = "updatedAt", default)]
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiVaultSessionRecord {
    pub agent: String,
    #[serde(rename = "sessionId")]
    pub session_id: String,
    #[serde(rename = "filePath")]
    pub file_path: String,
    #[serde(rename = "codexHome", default)]
    pub codex_home: Option<String>,
    pub title: String,
    #[serde(default)]
    pub cwd: Option<String>,
    #[serde(default)]
    pub branch: Option<String>,
    #[serde(rename = "createdAt", default)]
    pub created_at: Option<String>,
    #[serde(rename = "updatedAt", default)]
    pub updated_at: Option<String>,
    #[serde(rename = "modifiedAt", default)]
    pub modified_at: Option<String>,
    #[serde(rename = "messageCount", default)]
    pub message_count: i64,
    #[serde(rename = "resumeCommand", default)]
    pub resume_command: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranscriptReadOutcome {
    #[serde(rename = "byteOffset")]
    pub byte_offset: i64,
    #[serde(rename = "prefixHash", default)]
    pub prefix_hash: Option<String>,
    #[serde(default)]
    pub session: Option<AiVaultSessionRecord>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum WriteMode {
    Replace,
    Append,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionSearchSnapshotRow {
    pub path: String,
    pub identity: Option<SessionSearchFileIdentity>,
    #[serde(rename = "mtimeMs")]
    pub mtime_ms: f64,
    #[serde(rename = "sizeBytes")]
    pub size_bytes: Option<i64>,
    pub state: String,
    #[serde(rename = "failCount")]
    pub fail_count: i64,
    #[serde(rename = "failedMtimeMs")]
    pub failed_mtime_ms: Option<f64>,
    #[serde(rename = "byteOffset")]
    pub byte_offset: Option<i64>,
    #[serde(rename = "prefixHash")]
    pub prefix_hash: Option<String>,
    pub agent: Option<String>,
    #[serde(rename = "contentHash")]
    pub content_hash: SessionContentHash,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionSearchStateCounts {
    pub current: i64,
    pub due: i64,
    pub failed: i64,
    pub messages: i64,
    #[serde(rename = "sessionsByAgent")]
    pub sessions_by_agent: BTreeMap<String, i64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct WriteCommitOutcome {
    pub accepted: bool,
    #[serde(rename = "messagesDelta")]
    pub messages_delta: i64,
    #[serde(rename = "orphanedSessionRowId")]
    pub orphaned_session_row_id: Option<i64>,
    pub generation: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct FileCursor {
    session_row_id: Option<i64>,
    byte_offset: i64,
}

struct ActivePathFence {
    removed: bool,
    readers: usize,
}

struct ActiveWrite {
    candidate: SessionFileCandidate,
    expected: Option<FileCursor>,
    session: Option<i64>,
    hash: SessionContentHash,
    replaced: bool,
    fenced: bool,
    buffered_rows: Vec<TranscriptMessage>,
    buffered_chars: usize,
    fence_id: u64,
}

pub struct SessionSearchIndexStore {
    conn: Connection,
    commit_chars: usize,
    retention_cutoff_ms: Option<f64>,
    active_writes: HashMap<u64, ActiveWrite>,
    active_paths: HashMap<String, (u64, ActivePathFence)>,
    next_fence_id: u64,
}

impl SessionSearchIndexStore {
    pub fn open(path: &Path, commit_chars: Option<usize>) -> Result<Self, HistoryError> {
        let conn = open_session_search_database(path)?;
        Ok(Self {
            conn,
            commit_chars: commit_chars.unwrap_or(SESSION_SEARCH_COMMIT_CHARS),
            retention_cutoff_ms: None,
            active_writes: HashMap::new(),
            active_paths: HashMap::new(),
            next_fence_id: 1,
        })
    }

    pub fn connection(&self) -> &Connection {
        &self.conn
    }

    pub fn set_retention_cutoff_ms(&mut self, cutoff_ms: Option<f64>) {
        self.retention_cutoff_ms = cutoff_ms;
    }

    pub fn generation(&self) -> Result<i64, HistoryError> {
        read_index_generation(&self.conn)
    }

    pub fn content_revision(&self) -> Result<i64, HistoryError> {
        read_index_content_revision(&self.conn)
    }

    pub fn incarnation(&self) -> Result<String, HistoryError> {
        read_index_incarnation(&self.conn)
    }

    fn read_cursor(&self, path: &str) -> Result<Option<FileCursor>, HistoryError> {
        Ok(self
            .conn
            .query_row(
                "SELECT session_row_id, byte_offset FROM files WHERE path = ?",
                params![path],
                |row| {
                    Ok(FileCursor {
                        session_row_id: row.get(0)?,
                        byte_offset: row.get(1)?,
                    })
                },
            )
            .optional()?)
    }

    fn read_content_hash(&self, session_row_id: i64) -> Result<SessionContentHash, HistoryError> {
        let row: Option<(Option<String>, i64)> = self
            .conn
            .query_row(
                "SELECT content_hash, content_hash_count FROM sessions WHERE id = ?",
                params![session_row_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;
        Ok(match row {
            Some((hash, count)) => SessionContentHash {
                hash,
                count: count.max(0) as usize,
            },
            None => SessionContentHash::default(),
        })
    }

    pub fn indexed_file(
        &self,
        path: &str,
        identity: Option<&SessionSearchFileIdentity>,
    ) -> Result<Option<SessionSearchIndexedFile>, HistoryError> {
        type RowTuple = (Option<f64>, Option<f64>, i64, f64, Option<i64>);
        let row: Option<RowTuple> = self
            .conn
            .query_row(
                "SELECT CAST(dev AS REAL), CAST(ino AS REAL), byte_offset, mtime_ms, size_bytes
                 FROM files WHERE path = ?",
                params![path],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                    ))
                },
            )
            .optional()?;
        let Some((dev, ino, byte_offset, mtime_ms, size_bytes)) = row else {
            return Ok(None);
        };
        if let (Some(id), Some(d), Some(i)) = (identity, dev, ino)
            && (d != id.dev || i != id.ino)
        {
            return Ok(None);
        }
        Ok(Some(SessionSearchIndexedFile {
            byte_offset: if byte_offset == PARTIAL_FILE_CURSOR {
                None
            } else {
                Some(byte_offset)
            },
            mtime_ms,
            size_bytes,
        }))
    }

    pub fn covers_transcript(
        &self,
        candidate: &SessionFileCandidate,
    ) -> Result<bool, HistoryError> {
        let Some(size_bytes) = candidate.file.size_bytes else {
            return Ok(false);
        };
        let identity = candidate.file.identity();
        let dev = identity.as_ref().map(|i| i.dev);
        let ino = identity.as_ref().map(|i| i.ino);
        let found: Option<i64> = self
            .conn
            .query_row(
                "SELECT 1 FROM files WHERE path = ? AND state = 'current'
                 AND mtime_ms = ? AND size_bytes = ? AND byte_offset = size_bytes
                 AND (? IS NULL OR (CAST(dev AS REAL) = ? AND CAST(ino AS REAL) = ?))",
                params![
                    candidate.file.path,
                    candidate.file.mtime_ms,
                    size_bytes,
                    dev,
                    dev,
                    ino
                ],
                |row| row.get(0),
            )
            .optional()?;
        Ok(found.is_some())
    }

    pub fn resumable_cursor(
        &self,
        candidate: &SessionFileCandidate,
    ) -> Result<Option<SessionSearchResumableCursor>, HistoryError> {
        let Some(size_bytes) = candidate.file.size_bytes else {
            return Ok(None);
        };
        let identity = candidate.file.identity();
        let dev = identity.as_ref().map(|i| i.dev);
        let ino = identity.as_ref().map(|i| i.ino);
        let row: Option<(i64, String)> = self
            .conn
            .query_row(
                "SELECT byte_offset, prefix_hash FROM files
                 WHERE path = ? AND state = 'current' AND prefix_hash IS NOT NULL
                 AND byte_offset > 0 AND byte_offset <= ?
                 AND (? IS NULL OR (CAST(dev AS REAL) = ? AND CAST(ino AS REAL) = ?))",
                params![candidate.file.path, size_bytes, dev, dev, ino],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;
        Ok(row.map(|(byte_offset, prefix_hash)| SessionSearchResumableCursor {
            byte_offset,
            prefix_hash,
        }))
    }

    pub fn begin_write(
        &mut self,
        handle: u64,
        candidate: SessionFileCandidate,
        mode: WriteMode,
        previous_byte_offset: i64,
    ) -> Result<bool, HistoryError> {
        if let Some(cutoff) = self.retention_cutoff_ms
            && candidate.file.mtime_ms < cutoff
        {
            return Ok(false);
        }
        let path = candidate.file.path.clone();
        let cursor = self.read_cursor(&path)?;
        if mode == WriteMode::Append {
            let Some(cur) = cursor else {
                return Ok(false);
            };
            if cur.byte_offset == PARTIAL_FILE_CURSOR || cur.byte_offset != previous_byte_offset {
                return Ok(false);
            }
        }
        let append = mode == WriteMode::Append;
        let session = cursor.and_then(|c| c.session_row_id);
        let hash = if append {
            if let Some(sid) = session {
                self.read_content_hash(sid)?
            } else {
                SessionContentHash::default()
            }
        } else {
            SessionContentHash::default()
        };

        let fence_id = if let Some((fid, fence)) = self.active_paths.get_mut(&path) {
            fence.readers += 1;
            *fid
        } else {
            let fid = self.next_fence_id;
            self.next_fence_id += 1;
            self.active_paths.insert(
                path,
                (
                    fid,
                    ActivePathFence {
                        removed: false,
                        readers: 1,
                    },
                ),
            );
            fid
        };

        self.active_writes.insert(
            handle,
            ActiveWrite {
                candidate,
                expected: cursor,
                session,
                hash,
                replaced: append,
                fenced: false,
                buffered_rows: Vec::new(),
                buffered_chars: 0,
                fence_id,
            },
        );
        Ok(true)
    }

    fn release_active_write(&mut self, handle: u64) {
        if let Some(active) = self.active_writes.remove(&handle) {
            let path = &active.candidate.file.path;
            let should_remove = if let Some((fid, fence)) = self.active_paths.get_mut(path) {
                if *fid == active.fence_id {
                    fence.readers = fence.readers.saturating_sub(1);
                    fence.readers == 0
                } else {
                    false
                }
            } else {
                false
            };
            if should_remove {
                self.active_paths.remove(path);
            }
        }
    }

    pub fn discard_write(&mut self, handle: u64) {
        self.release_active_write(handle);
    }

    pub fn add_messages(
        &mut self,
        handle: u64,
        messages: &[TranscriptMessage],
        identity: Option<&TranscriptSessionIdentity>,
    ) -> Result<WriteCommitOutcome, HistoryError> {
        let Some(active) = self.active_writes.get_mut(&handle) else {
            return Ok(WriteCommitOutcome {
                accepted: false,
                messages_delta: 0,
                orphaned_session_row_id: None,
                generation: self.generation()?,
            });
        };
        if active.fenced {
            self.release_active_write(handle);
            return Ok(WriteCommitOutcome {
                accepted: false,
                messages_delta: 0,
                orphaned_session_row_id: None,
                generation: self.generation()?,
            });
        }
        active.hash = fold_content_hash(&active.hash, messages);
        let chunked = search_message_rows(messages);
        let hash = active.hash.clone();
        self.add_prepared(handle, chunked, hash, identity)
    }

    pub fn add_prepared(
        &mut self,
        handle: u64,
        rows: Vec<TranscriptMessage>,
        hash: SessionContentHash,
        identity: Option<&TranscriptSessionIdentity>,
    ) -> Result<WriteCommitOutcome, HistoryError> {
        let mut total_delta = 0i64;
        let mut orphaned_out: Option<i64> = None;

        {
            let Some(active) = self.active_writes.get_mut(&handle) else {
                return Ok(WriteCommitOutcome {
                    accepted: false,
                    messages_delta: 0,
                    orphaned_session_row_id: None,
                    generation: self.generation()?,
                });
            };
            if active.fenced {
                self.release_active_write(handle);
                return Ok(WriteCommitOutcome {
                    accepted: false,
                    messages_delta: 0,
                    orphaned_session_row_id: None,
                    generation: self.generation()?,
                });
            }
            active.hash = hash;
            for row in rows {
                active.buffered_chars += row.text.encode_utf16().count();
                active.buffered_rows.push(row);
            }
        }

        let should_flush = self
            .active_writes
            .get(&handle)
            .is_some_and(|w| w.buffered_chars >= self.commit_chars && identity.is_some());

        if should_flush {
            let outcome = self.flush_write(handle, None, identity)?;
            total_delta += outcome.messages_delta;
            orphaned_out = outcome.orphaned_session_row_id;
            if !outcome.accepted {
                if let Some(active) = self.active_writes.get_mut(&handle) {
                    active.fenced = true;
                }
                self.release_active_write(handle);
                return Ok(WriteCommitOutcome {
                    accepted: false,
                    messages_delta: total_delta,
                    orphaned_session_row_id: orphaned_out,
                    generation: self.generation()?,
                });
            }
        }

        Ok(WriteCommitOutcome {
            accepted: true,
            messages_delta: total_delta,
            orphaned_session_row_id: orphaned_out,
            generation: self.generation()?,
        })
    }

    pub fn finish_write(
        &mut self,
        handle: u64,
        outcome: &TranscriptReadOutcome,
        hash: Option<SessionContentHash>,
        mark_current: bool,
    ) -> Result<WriteCommitOutcome, HistoryError> {
        let path = match self.active_writes.get_mut(&handle) {
            Some(active) => {
                if active.fenced {
                    self.release_active_write(handle);
                    return Ok(WriteCommitOutcome {
                        accepted: false,
                        messages_delta: 0,
                        orphaned_session_row_id: None,
                        generation: self.generation()?,
                    });
                }
                if let Some(h) = hash {
                    active.hash = h;
                }
                active.candidate.file.path.clone()
            }
            None => {
                return Ok(WriteCommitOutcome {
                    accepted: false,
                    messages_delta: 0,
                    orphaned_session_row_id: None,
                    generation: self.generation()?,
                });
            }
        };

        let result = self.flush_write(handle, Some(outcome), None);
        self.release_active_write(handle);
        let commit = result?;
        if commit.accepted && mark_current {
            self.set_file_state(&path, "current", None)?;
        }
        Ok(WriteCommitOutcome {
            generation: self.generation()?,
            ..commit
        })
    }

    fn flush_write(
        &mut self,
        handle: u64,
        outcome: Option<&TranscriptReadOutcome>,
        named: Option<&TranscriptSessionIdentity>,
    ) -> Result<WriteCommitOutcome, HistoryError> {
        let Some(active) = self.active_writes.get_mut(&handle) else {
            return Ok(WriteCommitOutcome {
                accepted: false,
                messages_delta: 0,
                orphaned_session_row_id: None,
                generation: read_index_generation(&self.conn)?,
            });
        };

        let path = active.candidate.file.path.clone();
        let fence_removed = match self.active_paths.get(&path) {
            Some((fid, fence)) => *fid != active.fence_id || fence.removed,
            None => true,
        };

        let decoded = outcome.and_then(|o| o.session.as_ref());
        let expected = active.expected;
        let mut session = active.session;
        let mut replaced = active.replaced;
        let mut orphaned: Option<i64> = None;
        let mut delta = 0i64;

        self.conn.execute_batch("BEGIN IMMEDIATE")?;
        let tx_res = (|| -> Result<bool, HistoryError> {
            if fence_removed {
                return Ok(false);
            }
            let current_cursor = self
                .conn
                .query_row(
                    "SELECT session_row_id, byte_offset FROM files WHERE path = ?",
                    params![path],
                    |row| {
                        Ok(FileCursor {
                            session_row_id: row.get(0)?,
                            byte_offset: row.get(1)?,
                        })
                    },
                )
                .optional()?;
            if current_cursor != expected {
                return Ok(false);
            }

            if let Some(out) = outcome
                && decoded.is_none()
            {
                delta -= drop_session_in_tx(&self.conn, session)?;
                session = None;
                upsert_file_in_tx(
                    &self.conn,
                    &active.candidate,
                    out.byte_offset,
                    None,
                    out.prefix_hash.as_deref(),
                )?;
            } else {
                if replaced {
                    if session.is_none() {
                        session = Some(create_session_row_in_tx(&self.conn, &active.candidate)?);
                    }
                } else {
                    let previous = session;
                    session = Some(create_session_row_in_tx(&self.conn, &active.candidate)?);
                    if let Some(prev_id) = previous {
                        self.conn
                            .execute("DELETE FROM sessions WHERE id = ?", params![prev_id])?;
                        orphaned = Some(prev_id);
                    }
                    replaced = true;
                }
                let sid = session.expect("session row exists");
                for row in &active.buffered_rows {
                    insert_search_message_in_tx(&self.conn, sid, row)?;
                    delta += 1;
                }
                if let Some(dec) = decoded {
                    update_session_in_tx(&self.conn, dec, sid, &active.hash)?;
                } else if let Some(id) = named {
                    update_provisional_session_in_tx(&self.conn, sid, id, &active.candidate)?;
                }
                let byte_offset = outcome.map_or(PARTIAL_FILE_CURSOR, |o| o.byte_offset);
                let prefix_hash = outcome.and_then(|o| o.prefix_hash.as_deref());
                upsert_file_in_tx(&self.conn, &active.candidate, byte_offset, Some(sid), prefix_hash)?;
            }
            Ok(true)
        })();

        match tx_res {
            Ok(true) => {
                self.conn.execute_batch("COMMIT")?;
                active.session = session;
                active.replaced = replaced;
                active.expected = Some(FileCursor {
                    session_row_id: session,
                    byte_offset: outcome.map_or(PARTIAL_FILE_CURSOR, |o| o.byte_offset),
                });
                active.buffered_rows.clear();
                active.buffered_chars = 0;
                Ok(WriteCommitOutcome {
                    accepted: true,
                    messages_delta: delta,
                    orphaned_session_row_id: orphaned,
                    generation: read_index_generation(&self.conn)?,
                })
            }
            Ok(false) => {
                let _ = self.conn.execute_batch("ROLLBACK");
                Ok(WriteCommitOutcome {
                    accepted: false,
                    messages_delta: 0,
                    orphaned_session_row_id: None,
                    generation: read_index_generation(&self.conn)?,
                })
            }
            Err(err) => {
                let _ = self.conn.execute_batch("ROLLBACK");
                Err(err)
            }
        }
    }

    pub fn remove_file(&mut self, path: &str) -> Result<i64, HistoryError> {
        if let Some((_, fence)) = self.active_paths.remove(path) {
            let _ = fence;
        }
        let cursor = self.read_cursor(path)?;
        self.conn.execute_batch("BEGIN IMMEDIATE")?;
        let res = (|| -> Result<i64, HistoryError> {
            let removed = drop_session_in_tx(&self.conn, cursor.and_then(|c| c.session_row_id))?;
            self.conn
                .execute("DELETE FROM files WHERE path = ?", params![path])?;
            Ok(removed)
        })();
        match res {
            Ok(removed) => {
                self.conn.execute_batch("COMMIT")?;
                Ok(removed)
            }
            Err(err) => {
                let _ = self.conn.execute_batch("ROLLBACK");
                Err(err)
            }
        }
    }

    pub fn set_file_state(
        &self,
        path: &str,
        state: &str,
        at_mtime_ms: Option<f64>,
    ) -> Result<(), HistoryError> {
        if state == "failed" {
            self.conn.execute(
                "INSERT INTO files(path, byte_offset, mtime_ms, state, fail_count, failed_mtime_ms)
                 VALUES (?, 0, ?, 'failed', 1, ?)
                 ON CONFLICT(path) DO UPDATE SET
                   state = 'failed',
                   fail_count = files.fail_count + 1,
                   failed_mtime_ms = excluded.failed_mtime_ms",
                params![path, at_mtime_ms.unwrap_or(0.0), at_mtime_ms],
            )?;
        } else {
            self.conn.execute(
                "UPDATE files SET state = ?, fail_count = 0, failed_mtime_ms = NULL WHERE path = ?",
                params![state, path],
            )?;
        }
        Ok(())
    }

    pub fn snapshot_rows(
        &self,
        path_filter: Option<&str>,
    ) -> Result<Vec<SessionSearchSnapshotRow>, HistoryError> {
        let sql = if path_filter.is_some() {
            "SELECT f.path, CAST(f.dev AS REAL), CAST(f.ino AS REAL),
                    f.mtime_ms, f.size_bytes, f.state, f.fail_count, f.failed_mtime_ms,
                    f.byte_offset, f.prefix_hash,
                    s.agent, s.content_hash, s.content_hash_count
             FROM files f LEFT JOIN sessions s ON s.id = f.session_row_id
             WHERE f.path = ?"
        } else {
            "SELECT f.path, CAST(f.dev AS REAL), CAST(f.ino AS REAL),
                    f.mtime_ms, f.size_bytes, f.state, f.fail_count, f.failed_mtime_ms,
                    f.byte_offset, f.prefix_hash,
                    s.agent, s.content_hash, s.content_hash_count
             FROM files f LEFT JOIN sessions s ON s.id = f.session_row_id"
        };
        let mut stmt = self.conn.prepare(sql)?;
        let map_row = |row: &rusqlite::Row<'_>| -> rusqlite::Result<SessionSearchSnapshotRow> {
            let dev: Option<f64> = row.get(1)?;
            let ino: Option<f64> = row.get(2)?;
            let raw_state: String = row.get(5)?;
            let state = match raw_state.as_str() {
                "due" => "due".to_string(),
                "failed" => "failed".to_string(),
                _ => "current".to_string(),
            };
            let byte_offset: i64 = row.get(8)?;
            let hash: Option<String> = row.get(11)?;
            let hash_count: Option<i64> = row.get(12)?;
            Ok(SessionSearchSnapshotRow {
                path: row.get(0)?,
                identity: match (dev, ino) {
                    (Some(d), Some(i)) => Some(SessionSearchFileIdentity { dev: d, ino: i }),
                    _ => None,
                },
                mtime_ms: row.get(3)?,
                size_bytes: row.get(4)?,
                state,
                fail_count: row.get(6)?,
                failed_mtime_ms: row.get(7)?,
                byte_offset: if byte_offset == PARTIAL_FILE_CURSOR {
                    None
                } else {
                    Some(byte_offset)
                },
                prefix_hash: row.get(9)?,
                agent: row.get(10)?,
                content_hash: SessionContentHash {
                    hash,
                    count: hash_count.unwrap_or(0).max(0) as usize,
                },
            })
        };
        let rows = if let Some(path) = path_filter {
            stmt.query_map(params![path], map_row)?
                .collect::<Result<Vec<_>, _>>()?
        } else {
            stmt.query_map([], map_row)?.collect::<Result<Vec<_>, _>>()?
        };
        Ok(rows)
    }

    pub fn state_counts(&self) -> Result<SessionSearchStateCounts, HistoryError> {
        let mut counts = SessionSearchStateCounts {
            current: 0,
            due: 0,
            failed: 0,
            messages: 0,
            sessions_by_agent: BTreeMap::new(),
        };
        {
            let mut stmt = self
                .conn
                .prepare("SELECT state, count(*) FROM files GROUP BY state")?;
            let rows = stmt.query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
            })?;
            for r in rows {
                let (state, n) = r?;
                match state.as_str() {
                    "current" => counts.current = n,
                    "due" => counts.due = n,
                    "failed" => counts.failed = n,
                    _ => {}
                }
            }
        }
        {
            let mut stmt = self
                .conn
                .prepare("SELECT agent, count(*) FROM sessions GROUP BY agent")?;
            let rows = stmt.query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
            })?;
            for r in rows {
                let (agent, n) = r?;
                counts.sessions_by_agent.insert(agent, n);
            }
        }
        counts.messages = self
            .conn
            .query_row("SELECT count(*) FROM messages", [], |row| row.get(0))?;
        Ok(counts)
    }

    pub fn compaction_due(&self) -> Result<bool, HistoryError> {
        session_search_index_compaction_due(&self.conn)
    }

    pub fn compact(&self, max_steps: Option<usize>) -> Result<CompactionResult, HistoryError> {
        compact_session_search_index(&self.conn, max_steps)
    }

    pub fn reclaim_free_pages(&self, pages: i64) -> Result<i64, HistoryError> {
        reclaim_session_search_free_pages(&self.conn, pages)
    }

    pub fn purge_older_than(
        &mut self,
        cutoff_ms: Option<f64>,
        reclaim: bool,
    ) -> Result<RetentionDeleteResult, HistoryError> {
        self.retention_cutoff_ms = cutoff_ms;
        delete_expired_search_files(&self.conn, cutoff_ms, reclaim)
    }

    pub fn drain_orphans(&self, session_row_id: Option<i64>) -> Result<i64, HistoryError> {
        match session_row_id {
            Some(sid) => drain_orphaned_session_messages(&self.conn, sid),
            None => drain_orphaned_messages(&self.conn),
        }
    }

    pub fn purge_tool_messages(&self) -> Result<ToolPurgeResult, HistoryError> {
        purge_tool_messages(&self.conn)
    }
}

fn create_session_row_in_tx(
    conn: &Connection,
    candidate: &SessionFileCandidate,
) -> Result<i64, HistoryError> {
    conn.execute(
        "INSERT INTO sessions(agent, session_id, file_path, title, resume_command)
         VALUES (?, '', ?, '', '')",
        params![candidate.agent, candidate.file.path],
    )?;
    Ok(conn.last_insert_rowid())
}

fn update_provisional_session_in_tx(
    conn: &Connection,
    row_id: i64,
    identity: &TranscriptSessionIdentity,
    candidate: &SessionFileCandidate,
) -> Result<(), HistoryError> {
    let updated_at = identity.updated_at.as_deref().or_else(|| {
        if candidate.agent == "cursor" {
            candidate.file.modified_at.as_deref()
        } else {
            None
        }
    });
    conn.execute(
        "UPDATE sessions SET session_id = ?, title = ?, cwd = ?, cwd_key = ?,
         created_at = ?, updated_at = ? WHERE id = ?",
        params![
            identity.session_id,
            identity.title.as_deref().unwrap_or(""),
            identity.cwd,
            cwd_key(identity.cwd.as_deref()),
            identity.created_at,
            updated_at,
            row_id
        ],
    )?;
    Ok(())
}

fn update_session_in_tx(
    conn: &Connection,
    session: &AiVaultSessionRecord,
    row_id: i64,
    content_hash: &SessionContentHash,
) -> Result<(), HistoryError> {
    let updated_at = session.updated_at.as_deref().or_else(|| {
        if session.agent == "cursor" {
            session.modified_at.as_deref()
        } else {
            None
        }
    });
    conn.execute(
        "UPDATE sessions SET agent = ?, session_id = ?, file_path = ?, codex_home = ?, title = ?,
         cwd = ?, cwd_key = ?, branch = ?, created_at = ?, updated_at = ?, message_count = ?,
         resume_command = ?, content_hash = ?, content_hash_count = ? WHERE id = ?",
        params![
            session.agent,
            session.session_id,
            session.file_path,
            session.codex_home,
            session.title,
            session.cwd,
            cwd_key(session.cwd.as_deref()),
            session.branch,
            session.created_at,
            updated_at,
            session.message_count,
            session.resume_command,
            content_hash.hash,
            content_hash.count as i64,
            row_id
        ],
    )?;
    Ok(())
}

fn upsert_file_in_tx(
    conn: &Connection,
    candidate: &SessionFileCandidate,
    byte_offset: i64,
    session_row_id: Option<i64>,
    prefix_hash: Option<&str>,
) -> Result<(), HistoryError> {
    let identity = candidate.file.identity();
    conn.execute(
        "INSERT INTO files(path, dev, ino, byte_offset, mtime_ms, size_bytes, session_row_id, prefix_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(path) DO UPDATE SET
           dev = CASE WHEN excluded.dev IS NOT NULL AND excluded.ino IS NOT NULL
             THEN excluded.dev ELSE files.dev END,
           ino = CASE WHEN excluded.dev IS NOT NULL AND excluded.ino IS NOT NULL
             THEN excluded.ino ELSE files.ino END,
           byte_offset = excluded.byte_offset,
           mtime_ms = excluded.mtime_ms,
           size_bytes = excluded.size_bytes,
           session_row_id = excluded.session_row_id,
           prefix_hash = excluded.prefix_hash",
        params![
            candidate.file.path,
            identity.as_ref().map(|i| i.dev),
            identity.as_ref().map(|i| i.ino),
            byte_offset,
            candidate.file.mtime_ms,
            candidate.file.size_bytes,
            session_row_id,
            prefix_hash
        ],
    )?;
    Ok(())
}

fn insert_search_message_in_tx(
    conn: &Connection,
    session_id: i64,
    message: &TranscriptMessage,
) -> Result<(), HistoryError> {
    conn.execute(
        "INSERT INTO messages(session_row_id, role, ts, text_truncated) VALUES (?, ?, ?, ?)",
        params![
            session_id,
            message.role,
            message.timestamp,
            if message.text_truncated { 1 } else { 0 }
        ],
    )?;
    let id = conn.last_insert_rowid();
    let user = if message.role == "user" {
        message.text.as_str()
    } else {
        ""
    };
    let assistant = if message.role == "assistant" {
        message.text.as_str()
    } else {
        ""
    };
    let tool = if message.role == "tool" {
        message.text.as_str()
    } else {
        ""
    };
    let identifiers = identifier_shadow_text(&message.text);
    conn.execute(
        "INSERT INTO messages_fts(rowid, user_text, assistant_text, tool_text, identifiers)
         VALUES (?, ?, ?, ?, ?)",
        params![id, user, assistant, tool, identifiers],
    )?;
    Ok(())
}

fn drop_session_in_tx(
    conn: &Connection,
    session_row_id: Option<i64>,
) -> Result<i64, HistoryError> {
    let Some(sid) = session_row_id else {
        return Ok(0);
    };
    let removed = delete_search_messages(conn, sid, -1)?;
    record_session_search_deleted_rows(conn, removed)?;
    conn.execute("DELETE FROM sessions WHERE id = ?", params![sid])?;
    Ok(removed)
}
