mod codex_history;
mod codex_line;
mod codex_protocol;
mod hermes_conversations;
mod hermes_messages;
mod hermes_protocol;
mod hermes_sqlite;
mod pi_branch;
mod pi_json;
mod pi_protocol;

pub use codex_protocol::serve_codex_history;
pub use hermes_messages::{HermesChatBlock, HermesChatMessage, read_hermes_chat_transcript};
pub use hermes_protocol::serve_hermes_history;
pub use hermes_sqlite::has_hermes_session;
pub use pi_protocol::serve_pi_history;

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
