use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const JOURNAL_DB_SCHEMA_VERSION: i64 = 4;
pub const JOURNAL_DB_OLDEST_RELEASED_VERSION: i64 = 3;
pub const AGENT_SESSION_JOURNAL_SCHEMA_VERSION: i64 = 4;
pub const JOURNAL_BUSY_TIMEOUT_MS: i64 = 5000;
pub const JOURNAL_SIZE_LIMIT_BYTES: i64 = 128 * 1024 * 1024;
pub const EPOCH_ROW_PAGE_SIZE: i64 = 128;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct JournalCursor {
    pub epoch: String,
    pub sequence: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct JournalCursorRange {
    pub epoch: String,
    #[serde(rename = "lastSequence")]
    pub last_sequence: i64,
    #[serde(rename = "oldestSequence")]
    pub oldest_sequence: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum JournalResume {
    Ok {
        ok: bool,
        #[serde(rename = "afterSequence")]
        after_sequence: i64,
    },
    Reset {
        ok: bool,
        reset: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct JournalStoredRow {
    pub epoch: String,
    pub seq: i64,
    pub ts: i64,
    #[serde(rename = "rowJson")]
    pub row_json: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct JournalDamage {
    pub sequence: i64,
    pub cause: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct JournalNewerMarker {
    pub sequence: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JournalEpochVerification {
    pub exists: bool,
    pub epoch: Option<String>,
    #[serde(rename = "contextEpoch")]
    pub context_epoch: Option<String>,
    #[serde(rename = "contextBoundary")]
    pub context_boundary: i64,
    #[serde(rename = "lastSequence")]
    pub last_sequence: i64,
    #[serde(rename = "oldestSequence")]
    pub oldest_sequence: i64,
    #[serde(rename = "rowCount")]
    pub row_count: usize,
    pub newer: Option<JournalNewerMarker>,
    pub damage: Option<JournalDamage>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JournalContextReadSince {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reset: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rows: Option<Vec<Value>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub through: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cursor: Option<JournalCursor>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct JournalRowInsertInput {
    pub epoch: String,
    pub seq: i64,
    pub ts: i64,
    #[serde(rename = "savedAt", default)]
    pub saved_at: Option<i64>,
    #[serde(rename = "rowJson")]
    pub row_json: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct JournalReplaceEpochResult {
    #[serde(rename = "previousEpoch")]
    pub previous_epoch: Option<String>,
    pub epoch: String,
    #[serde(rename = "rowsInserted")]
    pub rows_inserted: usize,
    #[serde(rename = "bytesWritten")]
    pub bytes_written: usize,
    #[serde(rename = "previousRowsDeleted")]
    pub previous_rows_deleted: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct JournalDomainRetiredResult {
    pub kind: String,
    pub deleted: usize,
    pub more: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct JournalPageReclaimResult {
    pub kind: String,
    pub more: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct JournalCompactionStateResult {
    pub kind: String,
    #[serde(rename = "completedAt")]
    pub completed_at: Option<i64>,
}
