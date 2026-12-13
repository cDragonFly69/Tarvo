use crate::HistoryError;
use rusqlite::{Connection, OpenFlags, OptionalExtension};
use std::{collections::HashSet, path::Path, time::Duration};

const BUSY_TIMEOUT_MS: u64 = 1_500;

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

pub(crate) struct ReadTransaction<'a>(&'a Connection);

impl<'a> ReadTransaction<'a> {
    pub(crate) fn begin(conn: &'a Connection) -> Result<Self, HistoryError> {
        conn.execute_batch("BEGIN DEFERRED")?;
        Ok(Self(conn))
    }
}

impl Drop for ReadTransaction<'_> {
    fn drop(&mut self) {
        let _ = self.0.execute_batch("ROLLBACK");
    }
}

pub(crate) struct HermesSchema {
    pub(crate) sessions: HashSet<String>,
    pub(crate) messages: HashSet<String>,
    pub(crate) has_state_meta: bool,
}

impl HermesSchema {
    pub(crate) fn session_select(&self) -> String {
        SESSION_COLUMNS
            .iter()
            .map(|col| {
                if self.sessions.contains(*col) {
                    (*col).to_string()
                } else {
                    format!("NULL AS {col}")
                }
            })
            .collect::<Vec<_>>()
            .join(", ")
    }

    pub(crate) fn model_only_clause(&self) -> &'static str {
        if self.messages.contains("display_metadata") {
            "AND (m.display_metadata IS NULL OR instr(m.display_metadata, 'model_only') = 0 OR COALESCE(json_extract(CASE WHEN json_valid(m.display_metadata) THEN m.display_metadata ELSE '{}' END, '$.model_only'), 0) = 0)"
        } else {
            ""
        }
    }
}

pub(crate) fn open_hermes_readonly(db_path: &Path) -> Result<Connection, HistoryError> {
    if !db_path.exists() {
        return Err(HistoryError::Io(std::io::Error::new(
            std::io::ErrorKind::NotFound,
            format!("Database file not found: {}", db_path.display()),
        )));
    }
    let conn = Connection::open_with_flags(
        db_path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    conn.busy_timeout(Duration::from_millis(BUSY_TIMEOUT_MS))?;
    conn.pragma_update(None, "query_only", "ON")?;
    Ok(conn)
}

fn table_columns(conn: &Connection, table: &str) -> Result<HashSet<String>, HistoryError> {
    let sql = format!("PRAGMA table_info({table})");
    let mut stmt = conn.prepare(&sql)?;
    let mut rows = stmt.query([])?;
    let mut cols = HashSet::new();
    while let Some(row) = rows.next()? {
        if let Ok(name) = row.get::<_, String>(1) {
            cols.insert(name);
        }
    }
    Ok(cols)
}

pub(crate) fn read_hermes_schema(conn: &Connection) -> Result<Option<HermesSchema>, HistoryError> {
    let sessions = table_columns(conn, "sessions")?;
    let messages = table_columns(conn, "messages")?;
    let has_sessions_req = ["id", "parent_session_id", "started_at"]
        .iter()
        .all(|col| sessions.contains(*col));
    let has_messages_req = ["id", "session_id", "role", "content", "timestamp"]
        .iter()
        .all(|col| messages.contains(*col));
    if !has_sessions_req || !has_messages_req {
        return Ok(None);
    }
    let has_state_meta = conn
        .query_row(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'state_meta' LIMIT 1",
            [],
            |_| Ok(()),
        )
        .optional()?
        .is_some();
    Ok(Some(HermesSchema {
        sessions,
        messages,
        has_state_meta,
    }))
}

pub fn has_hermes_session(db_path: &Path, session_id: &str) -> Result<bool, HistoryError> {
    let conn = open_hermes_readonly(db_path)?;
    let _tx = ReadTransaction::begin(&conn)?;
    if read_hermes_schema(&conn)?.is_none() {
        return Ok(false);
    }
    let found = conn
        .query_row(
            "SELECT 1 FROM sessions WHERE id = ? LIMIT 1",
            [session_id],
            |_| Ok(()),
        )
        .optional()?
        .is_some();
    Ok(found)
}
