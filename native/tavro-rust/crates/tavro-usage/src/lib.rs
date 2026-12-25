//! Rust port of Tavro's attributed usage rollups (Apache-2.0).
//! Includes Codex and Muse raw records; filesystem ownership remains with the desktop host.

mod account_projection;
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
mod error_classification;
mod event;
mod jsonl;
mod metric;
mod model_catalog;
mod muse_record;
mod opencode_record;
mod opencode_schema;
mod opencode_sqlite;
mod provider_protocol;
mod provider_record;
mod quota_aggregation;
mod quota_response;
mod raw_record_input;
mod session_effective_route;
mod session_inspector;
mod session_inspector_walk;
mod stream_terminal;
mod usage_timestamp;

pub use account_projection::{
    AccountFingerprint, AccountFingerprintInput, AntigravityAccountStateInput,
    AntigravityAccountStateProjection, AntigravityCurrentAccountMetaInput,
    AntigravityProjectedAccountSummary, AntigravityProjectedCurrentAccount,
    AntigravityStoredAccountMetaInput, CcSwitchManagedAccountRef, CcSwitchNativeAccountInput,
    CcSwitchNativeAccountProjection, ClaudeAccountMetadata, ClaudeAccountMetadataInput,
    ClaudeLoginRef, CodexAccountMetadata, CodexAccountMetadataInput, CodexIdentityFields,
    CodexIdentityMatchResult, CodexSystemDefaultRef, ManagedSubscriptionAccountInput,
    ProjectedProviderItem, ProviderGroupInput, ProviderGroupProjection, SubscriptionProvidersInput,
    codex_plan_workspace_label, evaluate_codex_identity_match, find_sensitive_metadata_key,
    is_same_claude_login, is_sensitive_metadata_key, normalize_account_fingerprint,
    parse_claude_account_metadata, parse_codex_account_metadata, project_antigravity_account_state,
    project_cc_switch_native_account, project_provider_groups, project_subscription_providers,
};
pub use aggregation::{Aggregation, Projection, aggregate};
pub use antigravity_dedupe::{PendingAntigravityDatabase, resolve_antigravity_candidates};
pub use antigravity_journal::{
    JournalScanOutput, JournalUsageEvent, UpdatedJournalSession,
    parse_antigravity_journal_usage_event, scan_antigravity_journal,
};
pub use antigravity_models::{
    ANTIGRAVITY_EFFORT_LEVELS, AntigravityDatabaseData, AntigravityTokenTotals,
    AntigravityUsageFile, AntigravityUsageRecord, UsageCandidate, antigravity_model_choices,
    antigravity_model_id_fallback, antigravity_rate_model, compose_antigravity_launch_model,
    is_concrete_antigravity_model, normalize_model_name, resolve_antigravity_model_alias,
    split_antigravity_model_level,
};
pub use antigravity_protocol::serve_antigravity_usage;
mod antigravity_quota;
pub use antigravity_quota::parse_antigravity_quota;
pub use antigravity_sqlite::read_antigravity_database;
pub use claude_aggregation::aggregate_claude_input;
pub use claude_projection_input::{ClaudeProjectionSession, project_claude_input};
pub use claude_record_input::parse_claude_records;
pub use codex_record::{CodexContext, parse_codex_record};
pub use error_classification::{
    ClaudeOAuthUsageErrorInput, ClaudeUsageErrorClassification, CodexRpcFailureClassification,
    CodexRpcFailureInput, DEFAULT_ERROR_SUMMARY_CHARS, ErrorSummaryInput,
    HttpUsageErrorClassification, HttpUsageErrorInput, MAX_ERROR_INPUT_BYTES,
    MAX_ERROR_SUMMARY_CHARS, MAX_HTTP_ERROR_BODY_CHARS, MIN_ERROR_SUMMARY_CHARS,
    SanitizedErrorSummary, ThrownUsageRequestErrorInput, ThrownUsageRequestErrorOutput,
    classify_claude_oauth_usage_error, classify_codex_rpc_failure_kind, classify_http_usage_error,
    classify_thrown_usage_request_error, detect_html_login_redirect, sanitize_error_summary,
};
pub use event::Event;
pub use jsonl::read_events;
pub use metric::Provider;
pub use model_catalog::{
    ConfiguredChoice, ConfiguredDefault, ModelCatalogListing, ModelOption, OptionChoice,
    configured_catalog_choice, merged_agent_model_catalog_models, normalize_and_dedupe_models,
};
pub use muse_record::{MuseContext, parse_muse_record};
pub use opencode_sqlite::aggregate_opencode_database;
pub use provider_protocol::{
    CcSwitchModelPageInput, CcSwitchModelPageOutput, CcSwitchParsedModel, CodexModelPageInput,
    CodexModelPageOutput, DecodeResponseFrameInput, DecodedResponseFrame, EncodeResponseFrameInput,
    EncodedResponseFrame, MAX_PROTOCOL_DELTAS, MAX_PROTOCOL_MODELS, MAX_PROTOCOL_PAYLOAD_BYTES,
    ModelDelta, ModelReasoningReplay, ModelUsageDelta, NormalizedProviderModelId,
    NormalizedProviderRequestParams, ProtocolCodecError, ProviderModelIdInput,
    ProviderRequestParamsInput, STANDARD_SERVICE_TIER, ServiceTierChoiceInput,
    decode_provider_response_frame, effective_agent_effort, effective_service_tier,
    encode_provider_response_frame, is_fast_service_tier, normalize_provider_model_id,
    normalize_provider_request_params, parse_cc_switch_model_catalog_page,
    parse_codex_model_catalog_page,
};
pub use quota_aggregation::{
    ActiveWindowRefreshPlan, ClassifiedCodexWindows, ClaudeExtraUsageBalance,
    ClaudeOAuthUsageResult, ClaudeUsageWindowInput, CodexCreditBalance,
    CodexIndividualLimitSnapshot, CodexProviderRateLimits, CodexRateLimitWindowsSnapshot,
    CodexRateWindowSnapshot, CodexRateWindowSnapshotExport, CodexResetCreditItem,
    InactiveAccountScheduleInput, InactiveAccountsRefreshDecision, MiniMaxRateLimits,
    MiniMaxUsageMetadata, MiniMaxUsageSnapshot, ProviderRefreshInput, RateLimitResetCredits,
    classify_codex_rate_limit_windows, evaluate_inactive_accounts_refresh, failure_retry_due,
    is_retry_after_active, is_same_claude_usage_reset, is_same_claude_usage_window,
    is_stale_claude_usage_window, map_backend_rate_limit_reset_credits, map_claude_oauth_usage,
    map_claude_usage_window, map_codex_backend_usage, map_codex_credits,
    map_codex_individual_limit_window, map_codex_rate_limit_window, map_codex_rpc_rate_limits,
    map_rpc_rate_limit_reset_credits, parse_claude_usage_reset_timestamp, parse_minimax_models,
    parse_minimax_usage_item, parse_minimax_usage_payload, plan_active_window_refresh,
    redact_minimax_secret, select_minimax_snapshot,
};
pub use quota_response::{
    CursorCurrentPeriodUsage, CursorUsageMapping, MuseRateLimits, MuseUsageReading,
    OpenCodeGoUsageWindows, ProviderRateLimits, RateLimitBucket, RateLimitWindow, UsageMetadata,
    is_opencode_go_no_access, map_cursor_current_period_usage, map_cursor_legacy_request_quota,
    map_cursor_usage_summary, map_kimi_usage_response, parse_antigravity_usage_stdout,
    parse_muse_usage_stdout, parse_opencode_go_billing_status, parse_opencode_go_usage_payload,
};
pub use raw_record_input::{RawUsageSession, aggregate_raw_records};
pub use session_effective_route::{
    EffectiveAntigravityAccount, EffectiveNativeAccount, EffectiveProviderSummary,
    EffectiveRouteCandidate, EffectiveSessionOptions, SessionEffectiveRouteInput,
    SessionEffectiveRouteResolution, resolve_session_effective_route,
};
pub use session_inspector::{
    ContextBreakdown, ContextSegment, ContextSegmentItem, RequestDetail, RequestTool,
    SessionInspectorReport, SessionInspectorRequest, SessionRequestEntry, SessionTurn, TokenRollup,
    inspect_session, provider_label,
};
pub use stream_terminal::{
    MAX_EVENT_BYTES, MAX_HTML_SNIFF_BYTES, MAX_OPEN_BLOCKS, MAX_STREAM_BYTES, MAX_STREAM_CHUNKS,
    StreamFormat, StreamProtocol, StreamTerminalError, StreamTerminalInput, StreamTerminalMachine,
    StreamTerminalOutput, evaluate_stream_terminal,
};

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
