use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use std::io::{self, BufRead, Write};
use tavro_usage::{
    AccountFingerprintInput, AntigravityAccountStateInput, CcSwitchModelPageInput,
    CcSwitchNativeAccountInput, ClaudeAccountMetadataInput, ClaudeLoginRef,
    ClaudeOAuthUsageErrorInput, ClaudeUsageWindowInput, CodexAccountMetadataInput,
    CodexIdentityFields, CodexModelPageInput, CodexRateLimitWindowsSnapshot, CodexRpcFailureInput,
    ConfiguredDefault, DecodeResponseFrameInput, EncodeResponseFrameInput, ErrorSummaryInput,
    HttpUsageErrorInput, InactiveAccountScheduleInput, ModelCatalogListing, ModelOption,
    ProviderGroupInput, ProviderModelIdInput, ProviderRefreshInput, ProviderRequestParamsInput,
    RateLimitWindow, SessionEffectiveRouteInput, StreamFormat, StreamProtocol, StreamTerminalInput,
    StreamTerminalMachine, SubscriptionProvidersInput, ThrownUsageRequestErrorInput,
    classify_claude_oauth_usage_error,
    classify_codex_rpc_failure_kind, classify_codex_rate_limit_windows, classify_http_usage_error,
    classify_thrown_usage_request_error, configured_catalog_choice, decode_provider_response_frame,
    encode_provider_response_frame, evaluate_codex_identity_match,
    evaluate_inactive_accounts_refresh, evaluate_stream_terminal, find_sensitive_metadata_key,
    is_opencode_go_no_access, is_same_claude_login, is_same_claude_usage_window,
    is_stale_claude_usage_window, map_backend_rate_limit_reset_credits, map_claude_oauth_usage,
    map_claude_usage_window, map_codex_backend_usage, map_codex_rpc_rate_limits,
    map_cursor_current_period_usage, map_cursor_legacy_request_quota, map_cursor_usage_summary,
    map_kimi_usage_response, merged_agent_model_catalog_models, normalize_account_fingerprint,
    normalize_and_dedupe_models, normalize_provider_model_id, normalize_provider_request_params,
    parse_antigravity_usage_stdout, parse_cc_switch_model_catalog_page,
    parse_claude_account_metadata, parse_codex_account_metadata, parse_codex_model_catalog_page,
    parse_minimax_usage_payload, parse_muse_usage_stdout, parse_opencode_go_billing_status,
    parse_opencode_go_usage_payload, plan_active_window_refresh, project_antigravity_account_state,
    project_cc_switch_native_account, project_provider_groups, project_subscription_providers,
    redact_minimax_secret, resolve_session_effective_route, sanitize_error_summary,
};

const MAX_REQUEST_LINE_BYTES: usize = 8 * 1024 * 1024;
const MAX_ACTIVE_STREAM_SESSIONS: usize = 128;

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
enum QuotaCatalogOp {
    ParseAntigravityUsage {
        stdout: String,
        #[serde(rename = "nowMs")]
        now_ms: f64,
    },
    ParseMuseUsage {
        stdout: String,
        #[serde(rename = "nowMs")]
        now_ms: f64,
    },
    ParseOpenCodeGoUsage {
        text: String,
    },
    ParseOpenCodeGoBilling {
        text: String,
    },
    IsOpenCodeGoNoAccess {
        text: String,
    },
    MapKimiUsage {
        payload: Value,
        #[serde(rename = "nowMs")]
        now_ms: f64,
    },
    MapCursorUsageSummary {
        payload: Value,
    },
    MapCursorCurrentPeriod {
        payload: Value,
    },
    MapCursorLegacyQuota {
        payload: Value,
    },
    NormalizeModelCatalog {
        models: Vec<ModelOption>,
    },
    MergeModelCatalog {
        discovered: Option<ModelCatalogListing>,
        live: Option<ModelCatalogListing>,
        configured: Option<ConfiguredDefault>,
        #[serde(default, rename = "modelSpecificEfforts")]
        model_specific_efforts: bool,
    },
    ConfiguredCatalogChoice {
        models: Vec<ModelOption>,
        #[serde(rename = "configuredModel")]
        configured_model: Option<String>,
    },
    IsSameClaudeUsageWindow {
        a: Option<RateLimitWindow>,
        b: Option<RateLimitWindow>,
    },
    IsStaleClaudeUsageWindow {
        previous: Option<RateLimitWindow>,
        incoming: RateLimitWindow,
        #[serde(rename = "nowMs")]
        now_ms: i64,
    },
    MapClaudeUsageWindow {
        raw: Option<ClaudeUsageWindowInput>,
        #[serde(rename = "windowMinutes")]
        window_minutes: u64,
    },
    MapClaudeOAuthUsage {
        payload: Value,
        #[serde(rename = "nowMs")]
        now_ms: i64,
    },
    ClassifyCodexRateLimitWindows {
        snapshot: Option<Box<CodexRateLimitWindowsSnapshot>>,
    },
    MapCodexRpcRateLimits {
        wrapper: Value,
        #[serde(rename = "nowMs")]
        now_ms: i64,
    },
    MapCodexBackendUsage {
        payload: Value,
        #[serde(rename = "nowMs")]
        now_ms: i64,
    },
    MapCodexBackendResetCredits {
        payload: Option<Value>,
    },
    ParseMiniMaxUsagePayload {
        #[serde(rename = "bodyText")]
        body_text: String,
        transport: String,
        models: Option<Value>,
        #[serde(rename = "nowMs")]
        now_ms: i64,
    },
    RedactMiniMaxSecret {
        value: String,
    },
    PlanActiveWindowRefresh {
        providers: Vec<ProviderRefreshInput>,
        #[serde(rename = "nowMs")]
        now_ms: i64,
    },
    EvaluateInactiveAccountsRefresh {
        accounts: Vec<InactiveAccountScheduleInput>,
        #[serde(rename = "lastFetchAtMs")]
        last_fetch_at_ms: i64,
        #[serde(rename = "inFlight")]
        in_flight: bool,
        force: bool,
        #[serde(rename = "nowMs")]
        now_ms: i64,
    },
    NormalizeAccountFingerprint {
        input: AccountFingerprintInput,
    },
    ParseCodexAccountMetadata {
        input: CodexAccountMetadataInput,
    },
    ParseClaudeAccountMetadata {
        input: ClaudeAccountMetadataInput,
    },
    EvaluateCodexIdentityMatch {
        selected: CodexIdentityFields,
        runtime: CodexIdentityFields,
    },
    IsSameClaudeLogin {
        left: ClaudeLoginRef,
        right: ClaudeLoginRef,
    },
    ProjectCcSwitchNativeAccount {
        input: CcSwitchNativeAccountInput,
    },
    ProjectSubscriptionProviders {
        input: SubscriptionProvidersInput,
    },
    ProjectProviderGroups {
        groups: Vec<ProviderGroupInput>,
    },
    ProjectAntigravityAccountState {
        input: AntigravityAccountStateInput,
    },
    NormalizeProviderModelId {
        input: ProviderModelIdInput,
    },
    NormalizeProviderRequestParams {
        input: ProviderRequestParamsInput,
    },
    DecodeProviderResponseFrame {
        input: DecodeResponseFrameInput,
    },
    EncodeProviderResponseFrame {
        input: EncodeResponseFrameInput,
    },
    ParseCodexModelCatalogPage {
        input: CodexModelPageInput,
    },
    ParseCcSwitchModelCatalogPage {
        input: CcSwitchModelPageInput,
    },
    EvaluateStreamTerminal {
        input: StreamTerminalInput,
    },
    StreamTerminalOpen {
        format: String,
        #[serde(default)]
        protocol: Option<String>,
        #[serde(default, rename = "contentType")]
        content_type: Option<String>,
        #[serde(default, rename = "maxBytes")]
        max_bytes: Option<usize>,
        #[serde(default, rename = "maxEventBytes")]
        max_event_bytes: Option<usize>,
    },
    StreamTerminalFeed {
        #[serde(rename = "sessionId")]
        session_id: u64,
        chunk: String,
    },
    StreamTerminalFinish {
        #[serde(rename = "sessionId")]
        session_id: u64,
    },
    ClassifyThrownUsageRequestError {
        input: ThrownUsageRequestErrorInput,
    },
    ClassifyClaudeOAuthUsageError {
        input: ClaudeOAuthUsageErrorInput,
    },
    ClassifyCodexRpcFailureKind {
        input: CodexRpcFailureInput,
    },
    ClassifyHttpUsageError {
        input: HttpUsageErrorInput,
    },
    SanitizeErrorSummary {
        input: ErrorSummaryInput,
    },
    ResolveSessionEffectiveRoute {
        input: SessionEffectiveRouteInput,
    },
}

#[derive(Debug, Deserialize)]
struct RequestEnvelope {
    id: u64,
    #[serde(flatten)]
    op: QuotaCatalogOp,
}

#[derive(Debug, Serialize)]
struct ResponseEnvelope<T: Serialize> {
    id: u64,
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    result: Option<T>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

struct StreamSessionStore {
    next_id: u64,
    sessions: BTreeMap<u64, StreamTerminalMachine>,
}

impl StreamSessionStore {
    fn new() -> Self {
        Self {
            next_id: 1,
            sessions: BTreeMap::new(),
        }
    }

    fn open(
        &mut self,
        format: &str,
        protocol: Option<&str>,
        content_type: Option<String>,
        max_bytes: Option<usize>,
        max_event_bytes: Option<usize>,
    ) -> Result<Value, String> {
        if self.sessions.len() >= MAX_ACTIVE_STREAM_SESSIONS {
            return Err(format!(
                "active stream terminal sessions exceeded limit ({MAX_ACTIVE_STREAM_SESSIONS})"
            ));
        }
        let parsed_format = StreamFormat::parse(format)?;
        let parsed_protocol = StreamProtocol::parse(protocol)?;
        let machine = StreamTerminalMachine::new(
            parsed_format,
            parsed_protocol,
            content_type,
            max_bytes,
            max_event_bytes,
        );
        let state = machine.snapshot();
        let session_id = self.next_id;
        self.next_id = self.next_id.saturating_add(1);
        self.sessions.insert(session_id, machine);
        serde_json::to_value(serde_json::json!({
            "sessionId": session_id,
            "state": state,
        }))
        .map_err(|e| e.to_string())
    }

    fn feed(&mut self, session_id: u64, chunk: &str) -> Result<Value, String> {
        let machine = self
            .sessions
            .get_mut(&session_id)
            .ok_or_else(|| format!("unknown stream terminal session: {session_id}"))?;
        let state = machine.feed_chunk(chunk);
        serde_json::to_value(state).map_err(|e| e.to_string())
    }

    fn finish(&mut self, session_id: u64) -> Result<Value, String> {
        let mut machine = self
            .sessions
            .remove(&session_id)
            .ok_or_else(|| format!("unknown stream terminal session: {session_id}"))?;
        let state = machine.finish();
        serde_json::to_value(state).map_err(|e| e.to_string())
    }
}

fn handle_op(op: QuotaCatalogOp, stream_sessions: &mut StreamSessionStore) -> Result<Value, String> {
    match op {
        QuotaCatalogOp::ParseAntigravityUsage { stdout, now_ms } => {
            serde_json::to_value(parse_antigravity_usage_stdout(&stdout, now_ms))
                .map_err(|e| e.to_string())
        }
        QuotaCatalogOp::ParseMuseUsage { stdout, now_ms } => {
            serde_json::to_value(parse_muse_usage_stdout(&stdout, now_ms))
                .map_err(|e| e.to_string())
        }
        QuotaCatalogOp::ParseOpenCodeGoUsage { text } => {
            serde_json::to_value(parse_opencode_go_usage_payload(&text))
                .map_err(|e| e.to_string())
        }
        QuotaCatalogOp::ParseOpenCodeGoBilling { text } => {
            serde_json::to_value(parse_opencode_go_billing_status(&text))
                .map_err(|e| e.to_string())
        }
        QuotaCatalogOp::IsOpenCodeGoNoAccess { text } => {
            Ok(Value::Bool(is_opencode_go_no_access(&text)))
        }
        QuotaCatalogOp::MapKimiUsage { payload, now_ms } => {
            serde_json::to_value(map_kimi_usage_response(&payload, now_ms))
                .map_err(|e| e.to_string())
        }
        QuotaCatalogOp::MapCursorUsageSummary { payload } => {
            serde_json::to_value(map_cursor_usage_summary(&payload)).map_err(|e| e.to_string())
        }
        QuotaCatalogOp::MapCursorCurrentPeriod { payload } => {
            serde_json::to_value(map_cursor_current_period_usage(&payload))
                .map_err(|e| e.to_string())
        }
        QuotaCatalogOp::MapCursorLegacyQuota { payload } => {
            serde_json::to_value(map_cursor_legacy_request_quota(&payload))
                .map_err(|e| e.to_string())
        }
        QuotaCatalogOp::NormalizeModelCatalog { models } => {
            serde_json::to_value(normalize_and_dedupe_models(models)).map_err(|e| e.to_string())
        }
        QuotaCatalogOp::MergeModelCatalog {
            discovered,
            live,
            configured,
            model_specific_efforts,
        } => serde_json::to_value(merged_agent_model_catalog_models(
            discovered.as_ref(),
            live.as_ref(),
            configured.as_ref(),
            model_specific_efforts,
        ))
        .map_err(|e| e.to_string()),
        QuotaCatalogOp::ConfiguredCatalogChoice {
            models,
            configured_model,
        } => serde_json::to_value(configured_catalog_choice(
            &models,
            configured_model.as_deref(),
        ))
        .map_err(|e| e.to_string()),
        QuotaCatalogOp::IsSameClaudeUsageWindow { a, b } => Ok(Value::Bool(
            is_same_claude_usage_window(a.as_ref(), b.as_ref()),
        )),
        QuotaCatalogOp::IsStaleClaudeUsageWindow {
            previous,
            incoming,
            now_ms,
        } => Ok(Value::Bool(is_stale_claude_usage_window(
            previous.as_ref(),
            &incoming,
            now_ms,
        ))),
        QuotaCatalogOp::MapClaudeUsageWindow {
            raw,
            window_minutes,
        } => serde_json::to_value(map_claude_usage_window(raw.as_ref(), window_minutes))
            .map_err(|e| e.to_string()),
        QuotaCatalogOp::MapClaudeOAuthUsage { payload, now_ms } => {
            serde_json::to_value(map_claude_oauth_usage(&payload, now_ms))
                .map_err(|e| e.to_string())
        }
        QuotaCatalogOp::ClassifyCodexRateLimitWindows { snapshot } => {
            serde_json::to_value(classify_codex_rate_limit_windows(snapshot.as_deref()))
                .map_err(|e| e.to_string())
        }
        QuotaCatalogOp::MapCodexRpcRateLimits { wrapper, now_ms } => {
            serde_json::to_value(map_codex_rpc_rate_limits(&wrapper, now_ms))
                .map_err(|e| e.to_string())
        }
        QuotaCatalogOp::MapCodexBackendUsage { payload, now_ms } => {
            serde_json::to_value(map_codex_backend_usage(&payload, now_ms))
                .map_err(|e| e.to_string())
        }
        QuotaCatalogOp::MapCodexBackendResetCredits { payload } => {
            let mapped = map_backend_rate_limit_reset_credits(payload.as_ref()).flatten();
            serde_json::to_value(mapped).map_err(|e| e.to_string())
        }
        QuotaCatalogOp::ParseMiniMaxUsagePayload {
            body_text,
            transport,
            models,
            now_ms,
        } => serde_json::to_value(parse_minimax_usage_payload(
            &body_text,
            &transport,
            models.as_ref(),
            now_ms,
        ))
        .map_err(|e| e.to_string()),
        QuotaCatalogOp::RedactMiniMaxSecret { value } => {
            Ok(Value::String(redact_minimax_secret(&value)))
        }
        QuotaCatalogOp::PlanActiveWindowRefresh { providers, now_ms } => {
            serde_json::to_value(plan_active_window_refresh(&providers, now_ms))
                .map_err(|e| e.to_string())
        }
        QuotaCatalogOp::EvaluateInactiveAccountsRefresh {
            accounts,
            last_fetch_at_ms,
            in_flight,
            force,
            now_ms,
        } => serde_json::to_value(evaluate_inactive_accounts_refresh(
            &accounts,
            last_fetch_at_ms,
            in_flight,
            force,
            now_ms,
        ))
        .map_err(|e| e.to_string()),
        QuotaCatalogOp::NormalizeAccountFingerprint { input } => {
            serde_json::to_value(normalize_account_fingerprint(&input)).map_err(|e| e.to_string())
        }
        QuotaCatalogOp::ParseCodexAccountMetadata { input } => {
            serde_json::to_value(parse_codex_account_metadata(&input)).map_err(|e| e.to_string())
        }
        QuotaCatalogOp::ParseClaudeAccountMetadata { input } => {
            serde_json::to_value(parse_claude_account_metadata(&input)).map_err(|e| e.to_string())
        }
        QuotaCatalogOp::EvaluateCodexIdentityMatch { selected, runtime } => {
            serde_json::to_value(evaluate_codex_identity_match(&selected, &runtime))
                .map_err(|e| e.to_string())
        }
        QuotaCatalogOp::IsSameClaudeLogin { left, right } => {
            Ok(Value::Bool(is_same_claude_login(&left, &right)))
        }
        QuotaCatalogOp::ProjectCcSwitchNativeAccount { input } => {
            serde_json::to_value(project_cc_switch_native_account(&input))
                .map_err(|e| e.to_string())
        }
        QuotaCatalogOp::ProjectSubscriptionProviders { input } => {
            serde_json::to_value(project_subscription_providers(&input)).map_err(|e| e.to_string())
        }
        QuotaCatalogOp::ProjectProviderGroups { groups } => {
            serde_json::to_value(project_provider_groups(&groups)).map_err(|e| e.to_string())
        }
        QuotaCatalogOp::ProjectAntigravityAccountState { input } => {
            serde_json::to_value(project_antigravity_account_state(&input))
                .map_err(|e| e.to_string())
        }
        QuotaCatalogOp::NormalizeProviderModelId { input } => {
            let result = normalize_provider_model_id(&input).map_err(|e| e.to_wire_error())?;
            serde_json::to_value(result).map_err(|e| e.to_string())
        }
        QuotaCatalogOp::NormalizeProviderRequestParams { input } => {
            let result =
                normalize_provider_request_params(&input).map_err(|e| e.to_wire_error())?;
            serde_json::to_value(result).map_err(|e| e.to_string())
        }
        QuotaCatalogOp::DecodeProviderResponseFrame { input } => {
            let result = decode_provider_response_frame(&input).map_err(|e| e.to_wire_error())?;
            serde_json::to_value(result).map_err(|e| e.to_string())
        }
        QuotaCatalogOp::EncodeProviderResponseFrame { input } => {
            let result = encode_provider_response_frame(&input).map_err(|e| e.to_wire_error())?;
            serde_json::to_value(result).map_err(|e| e.to_string())
        }
        QuotaCatalogOp::ParseCodexModelCatalogPage { input } => {
            let result = parse_codex_model_catalog_page(&input).map_err(|e| e.to_wire_error())?;
            serde_json::to_value(result).map_err(|e| e.to_string())
        }
        QuotaCatalogOp::ParseCcSwitchModelCatalogPage { input } => {
            let result =
                parse_cc_switch_model_catalog_page(&input).map_err(|e| e.to_wire_error())?;
            serde_json::to_value(result).map_err(|e| e.to_string())
        }
        QuotaCatalogOp::EvaluateStreamTerminal { input } => {
            let result = evaluate_stream_terminal(&input)?;
            serde_json::to_value(result).map_err(|e| e.to_string())
        }
        QuotaCatalogOp::StreamTerminalOpen {
            format,
            protocol,
            content_type,
            max_bytes,
            max_event_bytes,
        } => stream_sessions.open(
            &format,
            protocol.as_deref(),
            content_type,
            max_bytes,
            max_event_bytes,
        ),
        QuotaCatalogOp::StreamTerminalFeed { session_id, chunk } => {
            stream_sessions.feed(session_id, &chunk)
        }
        QuotaCatalogOp::StreamTerminalFinish { session_id } => stream_sessions.finish(session_id),
        QuotaCatalogOp::ClassifyThrownUsageRequestError { input } => {
            serde_json::to_value(classify_thrown_usage_request_error(&input))
                .map_err(|e| e.to_string())
        }
        QuotaCatalogOp::ClassifyClaudeOAuthUsageError { input } => {
            serde_json::to_value(classify_claude_oauth_usage_error(&input))
                .map_err(|e| e.to_string())
        }
        QuotaCatalogOp::ClassifyCodexRpcFailureKind { input } => {
            serde_json::to_value(classify_codex_rpc_failure_kind(&input))
                .map_err(|e| e.to_string())
        }
        QuotaCatalogOp::ClassifyHttpUsageError { input } => {
            serde_json::to_value(classify_http_usage_error(&input)).map_err(|e| e.to_string())
        }
        QuotaCatalogOp::SanitizeErrorSummary { input } => {
            serde_json::to_value(sanitize_error_summary(&input)).map_err(|e| e.to_string())
        }
        QuotaCatalogOp::ResolveSessionEffectiveRoute { input } => {
            serde_json::to_value(resolve_session_effective_route(&input))
                .map_err(|e| e.to_string())
        }
    }
}

fn is_account_projection_op(op_name: &str) -> bool {
    matches!(
        op_name,
        "normalizeAccountFingerprint"
            | "parseCodexAccountMetadata"
            | "parseClaudeAccountMetadata"
            | "evaluateCodexIdentityMatch"
            | "isSameClaudeLogin"
            | "projectCcSwitchNativeAccount"
            | "projectSubscriptionProviders"
            | "projectProviderGroups"
            | "projectAntigravityAccountState"
            | "normalizeProviderModelId"
            | "normalizeProviderRequestParams"
            | "resolveSessionEffectiveRoute"
    )
}

pub fn serve<R: BufRead, W: Write>(mut reader: R, writer: &mut W) -> io::Result<()> {
    let mut buf = Vec::with_capacity(4096);
    let mut stream_sessions = StreamSessionStore::new();
    loop {
        buf.clear();
        let bytes_read = read_bounded_line(&mut reader, &mut buf, MAX_REQUEST_LINE_BYTES)?;
        if bytes_read == 0 {
            break;
        }
        let line = std::str::from_utf8(&buf)
            .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "invalid UTF-8 request"))?;
        let trimmed = line.trim_end_matches(['\r', '\n']);
        if trimmed.is_empty() {
            continue;
        }
        let raw_value = serde_json::from_str::<Value>(trimmed);
        if let Ok(ref value) = raw_value {
            let op_name = value.get("op").and_then(|v| v.as_str()).unwrap_or("");
            if is_account_projection_op(op_name) && find_sensitive_metadata_key(value).is_some() {
                let id = value.get("id").and_then(|id| id.as_u64()).unwrap_or(0);
                let resp: ResponseEnvelope<Value> = ResponseEnvelope {
                    id,
                    ok: false,
                    result: None,
                    error: Some(
                        "sensitive credential field rejected in account projection metadata"
                            .to_string(),
                    ),
                };
                serde_json::to_writer(&mut *writer, &resp)?;
                writer.write_all(b"\n")?;
                writer.flush()?;
                continue;
            }
        }
        match serde_json::from_str::<RequestEnvelope>(trimmed) {
            Ok(req) => {
                let id = req.id;
                match handle_op(req.op, &mut stream_sessions) {
                    Ok(result) => {
                        let resp = ResponseEnvelope {
                            id,
                            ok: true,
                            result: Some(result),
                            error: None,
                        };
                        serde_json::to_writer(&mut *writer, &resp)?;
                    }
                    Err(err) => {
                        let resp: ResponseEnvelope<Value> = ResponseEnvelope {
                            id,
                            ok: false,
                            result: None,
                            error: Some(err),
                        };
                        serde_json::to_writer(&mut *writer, &resp)?;
                    }
                }
            }
            Err(err) => {
                let id = serde_json::from_str::<Value>(trimmed)
                    .ok()
                    .and_then(|v| v.get("id").and_then(|id| id.as_u64()))
                    .unwrap_or(0);
                let resp: ResponseEnvelope<Value> = ResponseEnvelope {
                    id,
                    ok: false,
                    result: None,
                    error: Some(format!("invalid quota-and-catalog request: {err}")),
                };
                serde_json::to_writer(&mut *writer, &resp)?;
            }
        }
        writer.write_all(b"\n")?;
        writer.flush()?;
    }
    Ok(())
}

fn read_bounded_line<R: BufRead>(
    reader: &mut R,
    out: &mut Vec<u8>,
    max_bytes: usize,
) -> io::Result<usize> {
    let mut total = 0usize;
    loop {
        let available = reader.fill_buf()?;
        if available.is_empty() {
            return Ok(total);
        }
        let newline_pos = available.iter().position(|&b| b == b'\n');
        let take = newline_pos.map_or(available.len(), |idx| idx + 1);
        if total + take > max_bytes {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "quota-and-catalog request exceeded max line size",
            ));
        }
        out.extend_from_slice(&available[..take]);
        reader.consume(take);
        total += take;
        if newline_pos.is_some() {
            return Ok(total);
        }
    }
}
