//! Rust port of Tavro's attributed usage rollups (Apache-2.0).
//! Includes Codex and Muse raw records; filesystem ownership remains with the desktop host.

mod aggregation;
mod antigravity_dedupe;
mod antigravity_journal;
mod antigravity_models;
mod antigravity_protobuf;
mod antigravity_protocol;
mod antigravity_sqlite;
mod claude_aggregation;
mod claude_json;
mod claude_merge_input;
mod claude_projection;
mod claude_projection_input;
mod claude_projection_rows;
mod claude_record;
mod claude_record_input;
mod claude_rollup_frames;
mod claude_rollups;
mod codex_delta;
mod codex_json;
mod codex_record;
mod event;
mod jsonl;
mod metric;
mod model_catalog;
mod muse_record;
mod opencode_record;
mod opencode_schema;
mod opencode_sqlite;
mod provider_record;
mod quota_response;
mod raw_record_input;
mod usage_timestamp;

pub use aggregation::{Aggregation, Projection, aggregate};
pub use antigravity_dedupe::{PendingAntigravityDatabase, resolve_antigravity_candidates};
pub use antigravity_journal::{
    JournalScanOutput, JournalUsageEvent, UpdatedJournalSession,
    parse_antigravity_journal_usage_event, scan_antigravity_journal,
};
pub use antigravity_models::{
    AntigravityDatabaseData, AntigravityTokenTotals, AntigravityUsageFile, AntigravityUsageRecord,
    UsageCandidate,
};
pub use antigravity_protocol::serve_antigravity_usage;
pub use antigravity_sqlite::read_antigravity_database;
pub use claude_aggregation::aggregate_claude_input;
pub use claude_projection_input::project_claude_input;
pub use claude_record_input::parse_claude_records;
pub use codex_record::{CodexContext, parse_codex_record};
pub use event::Event;
pub use jsonl::read_events;
pub use metric::Provider;
pub use model_catalog::{
    ConfiguredChoice, ConfiguredDefault, ModelCatalogListing, ModelOption, OptionChoice,
    configured_catalog_choice, merged_agent_model_catalog_models, normalize_and_dedupe_models,
};
pub use muse_record::{MuseContext, parse_muse_record};
pub use opencode_sqlite::aggregate_opencode_database;
pub use quota_response::{
    CursorCurrentPeriodUsage, CursorUsageMapping, MuseRateLimits, MuseUsageReading,
    OpenCodeGoUsageWindows, ProviderRateLimits, RateLimitBucket, RateLimitWindow, UsageMetadata,
    is_opencode_go_no_access, map_cursor_current_period_usage, map_cursor_legacy_request_quota,
    map_cursor_usage_summary, map_kimi_usage_response, parse_antigravity_usage_stdout,
    parse_muse_usage_stdout, parse_opencode_go_billing_status, parse_opencode_go_usage_payload,
};
pub use raw_record_input::aggregate_raw_records;

use thiserror::Error;

#[derive(Debug, Error)]
pub enum UsageError {
    #[error("OpenCode SQLite read failed: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("usage input I/O failed: {0}")]
    Io(#[from] std::io::Error),
    #[error("usage line {line}: {message}")]
    InvalidLine { line: usize, message: String },
    #[error("invalid usage event: {0}")]
    InvalidEvent(String),
    #[error("cannot initialize Unicode ordering: {0}")]
    Collation(String),
}
