mod antigravity_history;
mod chat_types;
mod claude_history;
mod codex_history;
mod codex_line;
mod codex_protocol;
mod grok_history;
mod hermes_conversations;
mod hermes_messages;
mod hermes_protocol;
mod hermes_sqlite;
mod journal_epoch;
mod journal_protocol;
mod journal_store;
mod journal_types;
mod omp_history;
mod opencode_blocks;
mod opencode_history;
mod pi_branch;
mod pi_json;
mod pi_protocol;
mod raster_image;
mod search_cursor;
mod search_engine;
mod search_filter;
mod search_index_compaction;
mod search_index_protocol;
mod search_index_schema;
mod search_index_text;
mod search_index_writer;
mod search_planner;
mod search_protocol;
mod search_ranking;
mod search_retrieval;
mod search_snippet;
mod search_typo;
mod search_types;
mod session_list;
mod session_record_validation;

pub use antigravity_history::serve_antigravity_history;
pub use claude_history::serve_claude_history;
pub use codex_protocol::serve_codex_history;
pub use grok_history::serve_grok_history;
pub use hermes_messages::{HermesChatBlock, HermesChatMessage, read_hermes_chat_transcript};
pub use hermes_protocol::serve_hermes_history;
pub use hermes_sqlite::has_hermes_session;
pub use journal_epoch::{
    find_sequence_gap, journal_context_epoch, journal_wrote_before_open,
    read_journal_context_since, read_journal_rows_after, read_journal_session_epoch,
    resolve_journal_resume, verify_journal_epoch,
};
pub use journal_protocol::serve_session_journal;
pub use journal_store::JournalStore;
pub use journal_types::{
    JournalCursor, JournalCursorRange, JournalDamage, JournalEpochVerification, JournalResume,
    JournalRowInsertInput, JournalStoredRow,
};
pub use omp_history::serve_omp_history;
pub use opencode_history::{handle_opencode_history_request, serve_opencode_history};
pub use pi_protocol::serve_pi_history;
pub use search_engine::SessionSearchEngine;
pub use search_index_compaction::{
    CompactionResult, RetentionDeleteResult, ToolPurgeResult, compact_session_search_index,
    delete_expired_search_files, drain_orphaned_messages, drain_orphaned_session_messages,
    purge_tool_messages, reclaim_session_search_free_pages, record_session_search_deleted_rows,
    session_search_index_compaction_due,
};
pub use search_index_protocol::serve_session_search_index;
pub use search_index_schema::{
    PARTIAL_FILE_CURSOR, SESSION_SEARCH_SCHEMA_VERSION, open_session_search_database,
    read_index_content_revision, read_index_generation, read_index_incarnation,
};
pub use search_index_text::{
    SessionContentHash, TranscriptMessage, chunk_message_text, cwd_key, fold_content_hash,
    identifier_shadow_terms, identifier_shadow_text, search_message_rows,
};
pub use search_index_writer::{
    AiVaultSessionRecord, SessionCandidateFile, SessionFileCandidate, SessionSearchFileIdentity,
    SessionSearchIndexStore, SessionSearchIndexedFile, SessionSearchResumableCursor,
    SessionSearchSnapshotRow, SessionSearchStateCounts, TranscriptReadOutcome,
    TranscriptSessionIdentity, WriteCommitOutcome, WriteMode,
};
pub use search_protocol::serve_session_search;
pub use session_list::{
    SESSION_LIST_DEFAULT_LIMIT, SESSION_LIST_MAX_BACKGROUND_BYTES, SESSION_LIST_MAX_BACKGROUND_IDS,
    SESSION_LIST_MAX_CURSOR_BYTES, SESSION_LIST_MAX_LIMIT, SESSION_LIST_MAX_RECORD_JSON_BYTES,
    SESSION_LIST_MAX_REQUEST_BYTES, SESSION_LIST_MAX_TAB_ROWS, SessionListAggregate,
    SessionListLastTurn, SessionListLocation, SessionListRow, SessionListStatusCounts,
    serve_session_list,
};
pub use search_types::{
    SessionSearchCursorError, SessionSearchFilters, SessionSearchRequest, SessionSearchResponse,
    SessionSearchScope, SessionSearchSort,
};

#[derive(Debug, thiserror::Error)]
pub enum HistoryError {
    #[error("{0}")]
    Invalid(String),
    #[error(transparent)]
    Sqlite(#[from] rusqlite::Error),
    #[error(transparent)]
    Io(#[from] std::io::Error),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
}
