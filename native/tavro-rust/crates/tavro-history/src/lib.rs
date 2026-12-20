mod codex_history;
mod codex_line;
mod codex_protocol;
mod pi_branch;
mod pi_json;
mod pi_protocol;

pub use codex_protocol::serve_codex_history;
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
