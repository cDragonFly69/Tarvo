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
mod search_planner;
mod search_protocol;
mod search_ranking;
mod search_retrieval;
mod search_snippet;
mod search_typo;
mod search_types;

pub use antigravity_history::serve_antigravity_history;
pub use claude_history::serve_claude_history;
pub use codex_protocol::serve_codex_history;
pub use grok_history::serve_grok_history;
pub use hermes_messages::{HermesChatBlock, HermesChatMessage, read_hermes_chat_transcript};
pub use hermes_protocol::serve_hermes_history;
pub use hermes_sqlite::has_hermes_session;
pub use omp_history::serve_omp_history;
pub use opencode_history::serve_opencode_history;
pub use pi_protocol::serve_pi_history;
pub use search_engine::SessionSearchEngine;
pub use search_protocol::serve_session_search;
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
