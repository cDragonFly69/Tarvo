//! Rust port of Tavro's attributed usage rollups (Apache-2.0).
//! Provider log decoding and desktop lifecycle remain separate migration work.

mod aggregation;
mod event;
mod jsonl;
mod metric;

pub use aggregation::{Aggregation, Projection, aggregate};
pub use event::Event;
pub use jsonl::read_events;
pub use metric::Provider;

use thiserror::Error;

#[derive(Debug, Error)]
pub enum UsageError {
    #[error("usage input I/O failed: {0}")]
    Io(#[from] std::io::Error),
    #[error("usage line {line}: {message}")]
    InvalidLine { line: usize, message: String },
    #[error("invalid usage event: {0}")]
    InvalidEvent(String),
    #[error("cannot initialize Unicode ordering: {0}")]
    Collation(String),
}
