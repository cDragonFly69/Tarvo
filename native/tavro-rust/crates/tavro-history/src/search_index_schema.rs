use crate::HistoryError;
use rusqlite::{Connection, OpenFlags, OptionalExtension, params};
use std::path::Path;

pub const SESSION_SEARCH_SCHEMA_VERSION: i64 = 8;
pub const PARTIAL_FILE_CURSOR: i64 = -1;

const GENERATION_KEY: &str = "index_generation";
const INCARNATION_KEY: &str = "index_incarnation";
const MAINTENANCE_KEY: &str = "index_maintenance_generation";
pub const DELETED_ROWS_KEY: &str = "fts_deleted_rows";
pub const ROWS_AT_COMPACTION_KEY: &str = "fts_rows_at_compaction";
pub const COMPACTION_STARTED_KEY: &str = "fts_compaction_started_at_deleted";
pub const TOOL_PURGE_SCANNED_KEY: &str = "tool_purge_scanned_rowid";
pub const TOOL_PURGE_FLOOR_KEY: &str = "tool_purge_floor_rowid";

const SCHEMA_SQL: &str = r#"
CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  agent TEXT NOT NULL,
  session_id TEXT NOT NULL,
  file_path TEXT NOT NULL,
  codex_home TEXT,
  title TEXT NOT NULL,
  cwd TEXT,
  cwd_key TEXT,
  branch TEXT,
  created_at TEXT,
  updated_at TEXT,
  message_count INTEGER NOT NULL DEFAULT 0,
  resume_command TEXT NOT NULL,
  content_hash TEXT,
  content_hash_count INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS sessions_agent ON sessions(agent);
CREATE INDEX IF NOT EXISTS sessions_updated_at ON sessions(updated_at);
CREATE INDEX IF NOT EXISTS sessions_cwd_key ON sessions(cwd_key);
CREATE TABLE IF NOT EXISTS files(
  path TEXT PRIMARY KEY,
  dev INTEGER,
  ino INTEGER,
  byte_offset INTEGER NOT NULL,
  mtime_ms REAL NOT NULL,
  size_bytes INTEGER,
  session_row_id INTEGER,
  state TEXT NOT NULL DEFAULT 'current',
  fail_count INTEGER NOT NULL DEFAULT 0,
  failed_mtime_ms REAL,
  prefix_hash TEXT
);
CREATE INDEX IF NOT EXISTS files_mtime ON files(mtime_ms);
CREATE INDEX IF NOT EXISTS files_session_mtime ON files(session_row_id, mtime_ms);
CREATE TABLE IF NOT EXISTS messages(
  id INTEGER PRIMARY KEY,
  session_row_id INTEGER NOT NULL,
  role TEXT NOT NULL,
  ts TEXT,
  text_truncated INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS messages_session ON messages(session_row_id);
CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
  user_text, assistant_text, tool_text, identifiers, tokenize="unicode61 tokenchars '_.-/+'", detail=full
);
UPDATE files SET byte_offset = -1 WHERE session_row_id IN (
  SELECT sessions.id
  FROM (SELECT 1 WHERE NOT EXISTS (
    SELECT 1 FROM meta WHERE key = 'grok_files_version' AND value = '1'
  )) AS pending CROSS JOIN sessions
  WHERE sessions.agent = 'grok'
);
INSERT OR REPLACE INTO meta(key, value) VALUES ('grok_files_version', '1');
UPDATE files SET byte_offset = -1 WHERE session_row_id IN (
  SELECT sessions.id
  FROM (SELECT 1 WHERE NOT EXISTS (
    SELECT 1 FROM meta WHERE key = 'pi_title_files_version' AND value = '1'
  )) AS pending CROSS JOIN sessions
  WHERE sessions.agent = 'pi'
);
INSERT OR REPLACE INTO meta(key, value) VALUES ('pi_title_files_version', '1');
"#;

const QUERY_SCHEMA_SQL: &str = r#"
CREATE VIRTUAL TABLE IF NOT EXISTS messages_vocab USING fts5vocab(messages_fts, 'row');
CREATE TRIGGER IF NOT EXISTS search_generation_file_insert AFTER INSERT ON files BEGIN
  INSERT INTO meta(key, value) VALUES ('index_generation', '1')
    ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + 1;
END;
CREATE TRIGGER IF NOT EXISTS search_generation_file_update AFTER UPDATE ON files BEGIN
  INSERT INTO meta(key, value) VALUES ('index_generation', '1')
    ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + 1;
END;
CREATE TRIGGER IF NOT EXISTS search_generation_file_delete AFTER DELETE ON files BEGIN
  INSERT INTO meta(key, value) VALUES ('index_generation', '1')
    ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + 1;
END;
CREATE TRIGGER IF NOT EXISTS search_generation_orphan_reclaim AFTER DELETE ON messages
WHEN NOT EXISTS (SELECT 1 FROM sessions WHERE id = OLD.session_row_id) BEGIN
  INSERT INTO meta(key, value) VALUES ('index_generation', '1')
    ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + 1;
END;
CREATE TRIGGER IF NOT EXISTS search_tool_purge_floor AFTER INSERT ON messages
WHEN NEW.role = 'tool' BEGIN
  INSERT INTO meta(key, value) VALUES ('tool_purge_floor_rowid', NEW.id - 1)
    ON CONFLICT(key) DO UPDATE SET
      value = MIN(CAST(value AS INTEGER), CAST(excluded.value AS INTEGER));
END;
"#;

const OWNED_QUERY_OBJECTS: &[&str] = &[
    "messages_vocab",
    "search_generation_file_insert",
    "search_generation_file_update",
    "search_generation_file_delete",
    "search_generation_orphan_reclaim",
    "search_tool_purge_floor",
];

fn generate_uuid_v4(conn: &Connection) -> Result<String, HistoryError> {
    let bytes: Vec<u8> = conn.query_row("SELECT randomblob(16)", [], |row| row.get(0))?;
    if bytes.len() != 16 {
        return Err(HistoryError::Invalid(
            "SQLite randomblob(16) returned unexpected length".to_string(),
        ));
    }
    let mut b = [0u8; 16];
    b.copy_from_slice(&bytes);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    Ok(format!(
        "{:02x}{:02x}{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}",
        b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], b[8], b[9], b[10], b[11], b[12], b[13],
        b[14], b[15]
    ))
}

fn remove_sqlite_files(path: &Path) {
    let base = path.to_string_lossy();
    for suffix in ["", "-wal", "-shm", "-journal"] {
        let candidate = format!("{base}{suffix}");
        let _ = std::fs::remove_file(candidate);
    }
}

pub fn open_session_search_database(path: &Path) -> Result<Connection, HistoryError> {
    let is_memory = path.to_str() == Some(":memory:");
    if !is_memory
        && let Some(parent) = path.parent()
        && !parent.as_os_str().is_empty()
    {
        std::fs::create_dir_all(parent)?;
    }

    let open_rw = || -> Result<Connection, HistoryError> {
        if is_memory {
            Ok(Connection::open_in_memory()?)
        } else {
            Ok(Connection::open_with_flags(
                path,
                OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE,
            )?)
        }
    };

    let mut conn = open_rw()?;
    let version: i64 = conn.pragma_query_value(None, "user_version", |row| row.get(0))?;
    if version != 0 && version != SESSION_SEARCH_SCHEMA_VERSION {
        drop(conn);
        if !is_memory {
            remove_sqlite_files(path);
        }
        conn = open_rw()?;
    }

    let current_version: i64 = conn.pragma_query_value(None, "user_version", |row| row.get(0))?;
    if current_version == 0 {
        conn.pragma_update(None, "auto_vacuum", "INCREMENTAL")?;
    }
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.pragma_update(None, "synchronous", "NORMAL")?;
    conn.pragma_update(None, "busy_timeout", 5000)?;

    conn.execute_batch(SCHEMA_SQL)?;
    conn.pragma_update(None, "user_version", SESSION_SEARCH_SCHEMA_VERSION)?;

    let incarnation = generate_uuid_v4(&conn)?;
    conn.execute(
        "INSERT OR IGNORE INTO meta(key, value) VALUES (?, ?)",
        params![INCARNATION_KEY, incarnation],
    )?;
    conn.execute(
        "INSERT OR IGNORE INTO meta(key, value) VALUES (?, ?)",
        params![MAINTENANCE_KEY, "0"],
    )?;
    conn.execute(
        "INSERT INTO messages_fts(messages_fts, rank) VALUES ('automerge', 8)",
        [],
    )?;
    conn.execute_batch(
        "UPDATE sessions SET updated_at = (
           SELECT strftime('%Y-%m-%dT%H:%M:%fZ', CAST(files.mtime_ms AS INTEGER) / 1000.0, 'unixepoch')
           FROM files WHERE files.path = sessions.file_path AND files.session_row_id = sessions.id
         )
         WHERE agent = 'cursor' AND updated_at IS NULL
           AND EXISTS (SELECT 1 FROM files WHERE files.path = sessions.file_path
             AND files.session_row_id = sessions.id);",
    )?;
    add_prefix_hash_column_if_missing(&conn)?;
    ensure_session_search_query_schema(&conn)?;
    seed_session_search_deleted_rows(&conn)?;
    Ok(conn)
}

pub fn add_prefix_hash_column_if_missing(conn: &Connection) -> Result<(), HistoryError> {
    conn.execute_batch("BEGIN IMMEDIATE")?;
    let res = (|| -> Result<(), HistoryError> {
        let mut stmt = conn.prepare("PRAGMA table_info(files)")?;
        let mut has_col = false;
        let rows = stmt.query_map([], |row| row.get::<_, String>(1))?;
        for col in rows {
            if col? == "prefix_hash" {
                has_col = true;
                break;
            }
        }
        if !has_col {
            conn.execute_batch("ALTER TABLE files ADD COLUMN prefix_hash TEXT")?;
        }
        Ok(())
    })();
    match res {
        Ok(()) => {
            conn.execute_batch("COMMIT")?;
            Ok(())
        }
        Err(err) => {
            let _ = conn.execute_batch("ROLLBACK");
            Err(err)
        }
    }
}

pub fn ensure_session_search_query_schema(conn: &Connection) -> Result<(), HistoryError> {
    let mut stmt = conn.prepare(
        "SELECT name FROM sqlite_master WHERE name IN (
           'messages_fts', 'messages_vocab',
           'search_generation_file_insert', 'search_generation_file_update',
           'search_generation_file_delete', 'search_generation_orphan_reclaim',
           'search_tool_purge_floor'
         )",
    )?;
    let mut present = std::collections::HashSet::new();
    let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
    for name in rows {
        present.insert(name?);
    }
    if !present.contains("messages_fts") {
        return Err(HistoryError::Invalid(
            "Session search index unavailable: missing messages_fts".to_string(),
        ));
    }
    if OWNED_QUERY_OBJECTS
        .iter()
        .any(|name| !present.contains(*name))
    {
        conn.execute_batch(QUERY_SCHEMA_SQL)?;
    }
    Ok(())
}

pub fn seed_session_search_deleted_rows(conn: &Connection) -> Result<(), HistoryError> {
    let exists: Option<i64> = conn
        .query_row(
            "SELECT 1 FROM meta WHERE key = ?",
            params![DELETED_ROWS_KEY],
            |row| row.get(0),
        )
        .optional()?;
    if exists.is_some() {
        return Ok(());
    }
    conn.execute(
        "INSERT OR IGNORE INTO meta(key, value)
         SELECT ?, MAX(0, COALESCE(MAX(id), 0) - COUNT(*)) FROM messages WHERE true",
        params![DELETED_ROWS_KEY],
    )?;
    Ok(())
}

pub fn read_index_generation(conn: &Connection) -> Result<i64, HistoryError> {
    let raw: Option<String> = conn
        .query_row(
            "SELECT value FROM meta WHERE key = ?",
            params![GENERATION_KEY],
            |row| row.get(0),
        )
        .optional()?;
    Ok(raw
        .and_then(|v| v.parse::<i64>().ok())
        .filter(|v| *v >= 0)
        .unwrap_or(0))
}

pub fn read_index_content_revision(conn: &Connection) -> Result<i64, HistoryError> {
    let generation = read_index_generation(conn)?;
    let raw: Option<String> = conn
        .query_row(
            "SELECT value FROM meta WHERE key = ?",
            params![MAINTENANCE_KEY],
            |row| row.get(0),
        )
        .optional()?;
    let maintenance = raw
        .and_then(|v| v.parse::<i64>().ok())
        .filter(|v| *v >= 0)
        .unwrap_or(0);
    Ok(generation - maintenance)
}

pub fn record_index_maintenance(conn: &Connection, before: i64) -> Result<(), HistoryError> {
    let delta = read_index_generation(conn)? - before;
    conn.execute(
        "INSERT INTO meta(key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + excluded.value",
        params![MAINTENANCE_KEY, delta.to_string()],
    )?;
    Ok(())
}

pub fn read_index_incarnation(conn: &Connection) -> Result<String, HistoryError> {
    let raw: Option<String> = conn
        .query_row(
            "SELECT value FROM meta WHERE key = ?",
            params![INCARNATION_KEY],
            |row| row.get(0),
        )
        .optional()?;
    raw.ok_or_else(|| HistoryError::Invalid("Session search index has no incarnation.".to_string()))
}
