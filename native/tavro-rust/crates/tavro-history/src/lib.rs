mod codex_history;
mod codex_line;
mod codex_protocol;
mod hermes_history;
mod opencode_history;
mod pi_branch;
mod pi_json;
mod pi_protocol;
mod provider_history;
mod provider_protocol;
mod sqlite_protocol;

pub use codex_protocol::serve_codex_history;
pub use pi_protocol::serve_pi_history;
pub use provider_protocol::serve_provider_history;
pub use sqlite_protocol::serve_sqlite_history;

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
