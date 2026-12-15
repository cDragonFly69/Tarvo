use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::collections::BTreeMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex, mpsc};
use std::thread;
use std::time::{Duration, Instant};

#[cfg(unix)]
use std::os::unix::process::{CommandExt, ExitStatusExt};

pub const DEFAULT_INITIALIZE_TIMEOUT_MS: u64 = 15_000;
pub const DEFAULT_CONFIG_READ_COLD_START_TIMEOUT_MS: u64 = 15_000;
pub const DEFAULT_CONFIG_READ_WARM_TIMEOUT_MS: u64 = 8_000;
pub const DEFAULT_SLOW_WARNING_THRESHOLD_MS: u64 = 3_000;
pub const DEFAULT_MAX_NOISE_LINES: usize = 256;
pub const DEFAULT_MAX_LINE_BYTES: usize = 16 * 1024 * 1024;
pub const DEFAULT_STDERR_TAIL_BYTES: usize = 4096;
pub const DEFAULT_MODEL_PROVIDER: &str = "openai";
// Official Codex CLI client identity so `codex app-server` emits official `originator`/`User-Agent` headers.
pub const CODEX_OFFICIAL_CLIENT_NAME: &str = "codex_cli_rs";
pub const CODEX_OFFICIAL_CLIENT_TITLE: &str = "Codex";
pub const CODEX_OFFICIAL_CLIENT_VERSION: &str = "0.0.0";

const CONFIG_READ_EMPTY_ERROR: &str =
    "Codex did not return its effective configuration. No message was sent.";
const CONFIG_READ_INVALID_PROVIDER_ERROR: &str =
    "Codex returned an invalid API provider. No message was sent.";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StartupPhase {
    Spawn,
    Initialize,
    ConfigRead,
    Complete,
}

impl StartupPhase {
    pub fn rpc_method(self) -> &'static str {
        match self {
            Self::Spawn => "spawn",
            Self::Initialize => "initialize",
            Self::ConfigRead => "config/read",
            Self::Complete => "complete",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartupPlan {
    pub phase: StartupPhase,
    pub is_cold_start: bool,
    pub effective_timeout_ms: Option<u64>,
    pub recommended_timeout_ms: u64,
    pub slow_warning_threshold_ms: u64,
    pub max_noise_lines: usize,
    pub initialize_params: Value,
}

pub fn default_initialize_params() -> Value {
    json!({
        "clientInfo": {
            "name": CODEX_OFFICIAL_CLIENT_NAME,
            "title": CODEX_OFFICIAL_CLIENT_TITLE,
            "version": CODEX_OFFICIAL_CLIENT_VERSION
        },
        "capabilities": {
            "experimentalApi": true,
            "requestAttestation": false,
            "mcpServerOpenaiFormElicitation": false,
            "extensions": {
                "openai/standard-form-input": {}
            }
        }
    })
}

pub fn plan_codex_startup(
    caller_timeout_ms: Option<u64>,
    is_cold_start: bool,
    phase: StartupPhase,
) -> StartupPlan {
    let (recommended_timeout_ms, effective_timeout_ms) = match phase {
        StartupPhase::Initialize => (DEFAULT_INITIALIZE_TIMEOUT_MS, caller_timeout_ms),
        StartupPhase::ConfigRead => {
            let base = if is_cold_start {
                DEFAULT_CONFIG_READ_COLD_START_TIMEOUT_MS
            } else {
                DEFAULT_CONFIG_READ_WARM_TIMEOUT_MS
            };
            // Respect explicit caller timeouts (never clamp down to 3s); default to cold/warm budget when null.
            let effective = Some(caller_timeout_ms.unwrap_or(base).max(1));
            (base, effective)
        }
        StartupPhase::Spawn | StartupPhase::Complete => {
            (DEFAULT_INITIALIZE_TIMEOUT_MS, caller_timeout_ms)
        }
    };

    let bound_for_warning = effective_timeout_ms.unwrap_or(recommended_timeout_ms);
    let slow_warning_threshold_ms = if bound_for_warning >= 2_000 {
        DEFAULT_SLOW_WARNING_THRESHOLD_MS.min(bound_for_warning / 2)
    } else {
        0
    };

    StartupPlan {
        phase,
        is_cold_start,
        effective_timeout_ms,
        recommended_timeout_ms,
        slow_warning_threshold_ms,
        max_noise_lines: DEFAULT_MAX_NOISE_LINES,
        initialize_params: default_initialize_params(),
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NoiseKind {
    AnsiBanner,
    LogLine,
    PlainText,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum StdoutLineClassification {
    Empty,
    #[serde(rename_all = "camelCase")]
    JsonRpcResponse {
        id: Value,
        #[serde(skip_serializing_if = "Option::is_none")]
        result: Option<Value>,
        #[serde(skip_serializing_if = "Option::is_none")]
        error: Option<Value>,
    },
    #[serde(rename_all = "camelCase")]
    JsonRpcNotification {
        method: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        params: Option<Value>,
    },
    #[serde(rename_all = "camelCase")]
    JsonRpcServerRequest {
        id: Value,
        method: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        params: Option<Value>,
    },
    #[serde(rename_all = "camelCase")]
    NoiseLine {
        noise_kind: NoiseKind,
        preview: String,
    },
    #[serde(rename_all = "camelCase")]
    InvalidJsonObject {
        preview: String,
    },
}

fn classify_noise_kind(trimmed: &str) -> NoiseKind {
    if trimmed.contains('\x1b') {
        return NoiseKind::AnsiBanner;
    }
    let upper = trimmed.to_ascii_uppercase();
    if upper.starts_with("INFO")
        || upper.starts_with("WARN")
        || upper.starts_with("DEBUG")
        || upper.starts_with("TRACE")
        || upper.starts_with("ERROR")
        || trimmed.starts_with('[')
    {
        return NoiseKind::LogLine;
    }
    NoiseKind::PlainText
}

pub fn redact_diagnostic_text(input: &str, max_chars: usize) -> String {
    let mut out = String::with_capacity(input.len().min(max_chars));
    let mut rest = input;
    while !rest.is_empty() && out.chars().count() < max_chars {
        if let Some(next) = redact_prefix(rest) {
            out.push_str(next.replacement);
            rest = next.remaining;
            continue;
        }
        let Some(ch) = rest.chars().next() else {
            break;
        };
        out.push(ch);
        rest = &rest[ch.len_utf8()..];
    }
    if out.chars().count() > max_chars {
        out.chars().take(max_chars).collect()
    } else {
        out
    }
}

struct RedactionMatch<'a> {
    replacement: &'static str,
    remaining: &'a str,
}

fn is_token_char(b: u8) -> bool {
    b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'+' | b'/' | b'=')
}

fn consume_token(s: &str) -> &str {
    let bytes = s.as_bytes();
    let mut i = 0;
    while i < bytes.len() && is_token_char(bytes[i]) {
        i += 1;
    }
    &s[i..]
}

fn starts_with_ignore_ascii_case(s: &str, prefix: &str) -> bool {
    s.len() >= prefix.len()
        && s.is_char_boundary(prefix.len())
        && s[..prefix.len()].eq_ignore_ascii_case(prefix)
}

fn redact_prefix(s: &str) -> Option<RedactionMatch<'_>> {
    if starts_with_ignore_ascii_case(s, "bearer ") {
        let after = s[7..].trim_start_matches(' ');
        if !after.is_empty() {
            return Some(RedactionMatch {
                replacement: "Bearer [REDACTED]",
                remaining: consume_token(after),
            });
        }
    }
    if s.starts_with("sk-") && s.len() >= 10 {
        return Some(RedactionMatch {
            replacement: "[REDACTED_KEY]",
            remaining: consume_token(s),
        });
    }
    for key in [
        "openai_api_key=",
        "api_key=",
        "access_token=",
        "refresh_token=",
        "authorization:",
    ] {
        if starts_with_ignore_ascii_case(s, key) {
            let after = s[key.len()..].trim_start_matches([' ', '"', '\'']);
            let rem = consume_token(after).trim_start_matches(['"', '\'']);
            return Some(RedactionMatch {
                replacement: "[REDACTED_SECRET]",
                remaining: rem,
            });
        }
    }
    None
}

pub fn classify_stdout_line(raw_line: &str) -> StdoutLineClassification {
    let stripped = raw_line.strip_prefix('\u{feff}').unwrap_or(raw_line);
    let trimmed = stripped.trim();
    if trimmed.is_empty() {
        return StdoutLineClassification::Empty;
    }
    match serde_json::from_str::<Value>(trimmed) {
        Ok(Value::Object(mut map)) => {
            let method = map
                .get("method")
                .and_then(Value::as_str)
                .map(str::to_string);
            let has_id = matches!(map.get("id"), Some(Value::Number(_)) | Some(Value::String(_)));
            if let (Some(method_name), true) = (method.as_ref(), has_id) {
                let id = map.remove("id").unwrap_or(Value::Null);
                let params = map.remove("params");
                return StdoutLineClassification::JsonRpcServerRequest {
                    id,
                    method: method_name.clone(),
                    params,
                };
            }
            if let Some(method_name) = method {
                let params = map.remove("params");
                return StdoutLineClassification::JsonRpcNotification {
                    method: method_name,
                    params,
                };
            }
            if has_id {
                let id = map.remove("id").unwrap_or(Value::Null);
                let result = map.remove("result");
                let error = map.remove("error");
                return StdoutLineClassification::JsonRpcResponse { id, result, error };
            }
            StdoutLineClassification::InvalidJsonObject {
                preview: redact_diagnostic_text(trimmed, 240),
            }
        }
        Ok(_) => StdoutLineClassification::InvalidJsonObject {
            preview: redact_diagnostic_text(trimmed, 240),
        },
        Err(_) => StdoutLineClassification::NoiseLine {
            noise_kind: classify_noise_kind(trimmed),
            preview: redact_diagnostic_text(trimmed, 240),
        },
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexConfiguredLaunchDefaults {
    pub model: Option<String>,
    pub effort: Option<String>,
    pub model_provider: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub personality: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub service_tier: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParsedConfigRead {
    pub configured_defaults: Option<CodexConfiguredLaunchDefaults>,
    pub resolved_provider: String,
    pub raw_model_provider: String,
    pub writable_roots: Option<Vec<String>>,
}

fn configured_text(value: &Value) -> Option<String> {
    value
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn parse_launch_defaults_from_config(
    config: &Map<String, Value>,
) -> Option<CodexConfiguredLaunchDefaults> {
    const STRING_KEYS: &[&str] = &[
        "model",
        "model_provider",
        "model_reasoning_effort",
        "personality",
        "service_tier",
    ];
    for key in STRING_KEYS {
        if let Some(val) = config.get(*key)
            && !val.is_null()
            && !val.is_string()
        {
            return None;
        }
    }
    let provider_val = config.get("model_provider");
    if let Some(val) = provider_val
        && !val.is_null()
        && configured_text(val).is_none()
    {
        return None;
    }
    let model_provider = provider_val
        .and_then(Value::as_str)
        .map(str::to_string)
        .unwrap_or_else(|| DEFAULT_MODEL_PROVIDER.to_string());
    Some(CodexConfiguredLaunchDefaults {
        model: config.get("model").and_then(configured_text),
        effort: config
            .get("model_reasoning_effort")
            .and_then(configured_text),
        model_provider,
        personality: config.get("personality").and_then(configured_text),
        service_tier: config.get("service_tier").and_then(configured_text),
    })
}

fn parse_writable_roots(config: &Map<String, Value>) -> Option<Vec<String>> {
    let Some(section) = config.get("sandbox_workspace_write") else {
        return Some(Vec::new());
    };
    if section.is_null() {
        return Some(Vec::new());
    }
    let Some(section_obj) = section.as_object() else {
        return Some(Vec::new());
    };
    let Some(roots) = section_obj.get("writable_roots") else {
        return Some(Vec::new());
    };
    let arr = roots.as_array()?;
    let mut result = Vec::with_capacity(arr.len());
    for item in arr {
        let s = item.as_str()?;
        result.push(s.to_string());
    }
    Some(result)
}

pub fn parse_config_read_response(
    response: &Value,
    http_provider: Option<&str>,
) -> Result<ParsedConfigRead, String> {
    let Some(config) = response.get("config").and_then(Value::as_object) else {
        return Err(CONFIG_READ_EMPTY_ERROR.to_string());
    };
    let raw_model_provider = match config.get("model_provider") {
        None | Some(Value::Null) => DEFAULT_MODEL_PROVIDER.to_string(),
        Some(Value::String(s)) if !s.is_empty() => s.clone(),
        _ => return Err(CONFIG_READ_INVALID_PROVIDER_ERROR.to_string()),
    };
    let resolved_provider = match http_provider {
        Some(hp) if raw_model_provider == DEFAULT_MODEL_PROVIDER => hp.to_string(),
        _ => raw_model_provider.clone(),
    };
    let configured_defaults = parse_launch_defaults_from_config(config);
    let writable_roots = parse_writable_roots(config);
    Ok(ParsedConfigRead {
        configured_defaults,
        resolved_provider,
        raw_model_provider,
        writable_roots,
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StartupDiagnosticKind {
    ColdStartSlow,
    ProcessExited,
    GenuineTimeout,
    ProtocolError,
    SpawnFailed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartupFailureInput {
    pub phase: StartupPhase,
    pub elapsed_ms: u64,
    pub budget_ms: u64,
    pub process_alive: bool,
    #[serde(default)]
    pub exit_code: Option<i32>,
    #[serde(default)]
    pub signal: Option<String>,
    #[serde(default)]
    pub stderr_tail: Option<String>,
    #[serde(default)]
    pub noise_lines_skipped: usize,
    #[serde(default)]
    pub notifications_seen: usize,
    #[serde(default)]
    pub rpc_error_code: Option<i64>,
    #[serde(default)]
    pub rpc_error_message: Option<String>,
    #[serde(default)]
    pub spawn_error: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartupDiagnostic {
    pub kind: StartupDiagnosticKind,
    pub phase: StartupPhase,
    pub method: String,
    pub retryable: bool,
    pub keep_waiting: bool,
    pub elapsed_ms: u64,
    pub budget_ms: u64,
    pub summary: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stderr_excerpt: Option<String>,
}

pub fn diagnose_startup_failure(input: &StartupFailureInput) -> StartupDiagnostic {
    let method = input.phase.rpc_method().to_string();
    let stderr_excerpt = input
        .stderr_tail
        .as_deref()
        .map(|s| redact_diagnostic_text(s.trim(), 400))
        .filter(|s| !s.is_empty());

    if let Some(spawn_err) = input.spawn_error.as_deref() {
        let redacted = redact_diagnostic_text(spawn_err.trim(), 300);
        return StartupDiagnostic {
            kind: StartupDiagnosticKind::SpawnFailed,
            phase: input.phase,
            method,
            retryable: false,
            keep_waiting: false,
            elapsed_ms: input.elapsed_ms,
            budget_ms: input.budget_ms,
            summary: format!("Failed to spawn codex app-server: {redacted}"),
            stderr_excerpt,
        };
    }

    if !input.process_alive || input.exit_code.is_some() || input.signal.is_some() {
        let exit_detail = match (input.exit_code, input.signal.as_deref()) {
            (Some(code), _) => format!("exit code {code}"),
            (None, Some(sig)) => format!("signal {sig}"),
            (None, None) => "unexpected EOF".to_string(),
        };
        let summary = match stderr_excerpt.as_deref() {
            Some(err) => format!(
                "Codex app-server exited during {method} after {}ms ({exit_detail}): {err}",
                input.elapsed_ms
            ),
            None => format!(
                "Codex app-server exited during {method} after {}ms ({exit_detail})",
                input.elapsed_ms
            ),
        };
        return StartupDiagnostic {
            kind: StartupDiagnosticKind::ProcessExited,
            phase: input.phase,
            method,
            retryable: true,
            keep_waiting: false,
            elapsed_ms: input.elapsed_ms,
            budget_ms: input.budget_ms,
            summary,
            stderr_excerpt,
        };
    }

    if input.rpc_error_code.is_some() || input.rpc_error_message.is_some() {
        let msg = input
            .rpc_error_message
            .as_deref()
            .map(|s| redact_diagnostic_text(s.trim(), 300))
            .unwrap_or_else(|| "unknown JSON-RPC error".to_string());
        let code_str = input
            .rpc_error_code
            .map(|c| format!(" (code {c})"))
            .unwrap_or_default();
        return StartupDiagnostic {
            kind: StartupDiagnosticKind::ProtocolError,
            phase: input.phase,
            method: method.clone(),
            retryable: input.rpc_error_code == Some(-32001),
            keep_waiting: false,
            elapsed_ms: input.elapsed_ms,
            budget_ms: input.budget_ms,
            summary: format!("Codex app-server rejected {method}{code_str}: {msg}"),
            stderr_excerpt,
        };
    }

    if input.elapsed_ms < input.budget_ms {
        return StartupDiagnostic {
            kind: StartupDiagnosticKind::ColdStartSlow,
            phase: input.phase,
            method: method.clone(),
            retryable: true,
            keep_waiting: true,
            elapsed_ms: input.elapsed_ms,
            budget_ms: input.budget_ms,
            summary: format!(
                "Codex app-server is still cold-starting during {method} ({}ms elapsed, budget {}ms; {} noise lines skipped, {} notifications seen)",
                input.elapsed_ms,
                input.budget_ms,
                input.noise_lines_skipped,
                input.notifications_seen
            ),
            stderr_excerpt,
        };
    }

    let activity = if input.notifications_seen > 0 || input.noise_lines_skipped > 0 {
        format!(
            " ({} notifications, {} non-JSON noise lines observed)",
            input.notifications_seen, input.noise_lines_skipped
        )
    } else {
        " (no stdout frames observed)".to_string()
    };
    StartupDiagnostic {
        kind: StartupDiagnosticKind::GenuineTimeout,
        phase: input.phase,
        method: method.clone(),
        retryable: true,
        keep_waiting: false,
        elapsed_ms: input.elapsed_ms,
        budget_ms: input.budget_ms,
        summary: format!(
            "Codex app-server timed out waiting for {method} after {}ms (budget {}ms){activity}",
            input.elapsed_ms, input.budget_ms
        ),
        stderr_excerpt,
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexStartupProbeRequest {
    pub program: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub cwd: Option<String>,
    #[serde(default)]
    pub env: BTreeMap<String, String>,
    #[serde(default)]
    pub initialize_timeout_ms: Option<u64>,
    #[serde(default)]
    pub config_read_timeout_ms: Option<u64>,
    #[serde(default = "default_true")]
    pub read_config: bool,
    #[serde(default)]
    pub config_cwd: Option<String>,
    #[serde(default)]
    pub http_provider: Option<String>,
    #[serde(default)]
    pub max_noise_lines: Option<usize>,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProbeStatus {
    Ready,
    ProcessExited,
    TimedOut,
    ProtocolError,
    SpawnFailed,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexStartupProbeResult {
    pub status: ProbeStatus,
    pub phase: StartupPhase,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub initialize_ms: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub config_read_ms: Option<u64>,
    pub total_ms: u64,
    pub noise_lines_skipped: usize,
    pub notifications_seen: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub initialize_result: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub config_read_result: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub configured_defaults: Option<CodexConfiguredLaunchDefaults>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resolved_provider: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub writable_roots: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub diagnostic: Option<StartupDiagnostic>,
}

enum StdoutEvent {
    Line(Box<StdoutLineClassification>),
    LineTooLong,
    Eof,
}

fn terminate_probe_child(child: &mut Child) {
    #[cfg(unix)]
    {
        let pid = child.id() as libc::pid_t;
        // SAFETY: Sending SIGTERM/SIGKILL to our own spawned process group (-pid).
        unsafe {
            libc::kill(-pid, libc::SIGTERM);
        }
        let deadline = Instant::now() + Duration::from_millis(250);
        loop {
            match child.try_wait() {
                Ok(Some(_)) => return,
                Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(15)),
                _ => break,
            }
        }
        unsafe {
            libc::kill(-pid, libc::SIGKILL);
        }
    }
    #[cfg(not(unix))]
    {
        let _ = child.kill();
    }
    let _ = child.wait();
}

fn read_child_exit_info(child: &mut Child) -> (bool, Option<i32>, Option<String>) {
    match child.try_wait() {
        Ok(Some(status)) => {
            #[cfg(unix)]
            let sig = status.signal().map(|s| format!("SIG{s}"));
            #[cfg(not(unix))]
            let sig = None;
            (false, status.code(), sig)
        }
        Ok(None) => (true, None, None),
        Err(_) => (false, None, None),
    }
}

fn read_bounded_line(
    reader: &mut impl BufRead,
    buf: &mut Vec<u8>,
    max_bytes: usize,
) -> std::io::Result<Option<bool>> {
    buf.clear();
    let mut total = 0usize;
    loop {
        let available = reader.fill_buf()?;
        if available.is_empty() {
            return Ok(if total == 0 { None } else { Some(false) });
        }
        if let Some(pos) = available.iter().position(|&b| b == b'\n') {
            let take = pos + 1;
            if total + take <= max_bytes {
                buf.extend_from_slice(&available[..take]);
                reader.consume(take);
                return Ok(Some(false));
            }
            reader.consume(take);
            return Ok(Some(true));
        }
        let len = available.len();
        if total + len <= max_bytes {
            buf.extend_from_slice(available);
            total += len;
            reader.consume(len);
        } else {
            reader.consume(len);
            // Drain until newline or EOF.
            loop {
                let more = reader.fill_buf()?;
                if more.is_empty() {
                    return Ok(Some(true));
                }
                if let Some(pos) = more.iter().position(|&b| b == b'\n') {
                    reader.consume(pos + 1);
                    return Ok(Some(true));
                }
                let more_len = more.len();
                reader.consume(more_len);
            }
        }
    }
}

fn json_id_matches(id: &Value, expected: u64) -> bool {
    id.as_u64() == Some(expected)
}

pub fn run_codex_startup_probe(req: &CodexStartupProbeRequest) -> CodexStartupProbeResult {
    let started = Instant::now();
    let init_timeout_ms = req
        .initialize_timeout_ms
        .unwrap_or(DEFAULT_INITIALIZE_TIMEOUT_MS)
        .max(1);
    let cfg_timeout_ms = req
        .config_read_timeout_ms
        .unwrap_or(DEFAULT_CONFIG_READ_COLD_START_TIMEOUT_MS)
        .max(1);
    let max_noise_lines = req.max_noise_lines.unwrap_or(DEFAULT_MAX_NOISE_LINES);

    let mut cmd = Command::new(&req.program);
    cmd.args(&req.args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(cwd) = req.cwd.as_deref() {
        cmd.current_dir(cwd);
    }
    for (k, v) in &req.env {
        cmd.env(k, v);
    }
    #[cfg(unix)]
    cmd.process_group(0);

    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(err) => {
            let elapsed_ms = started.elapsed().as_millis() as u64;
            let diag = diagnose_startup_failure(&StartupFailureInput {
                phase: StartupPhase::Spawn,
                elapsed_ms,
                budget_ms: init_timeout_ms,
                process_alive: false,
                exit_code: None,
                signal: None,
                stderr_tail: None,
                noise_lines_skipped: 0,
                notifications_seen: 0,
                rpc_error_code: None,
                rpc_error_message: None,
                spawn_error: Some(err.to_string()),
            });
            return CodexStartupProbeResult {
                status: ProbeStatus::SpawnFailed,
                phase: StartupPhase::Spawn,
                initialize_ms: None,
                config_read_ms: None,
                total_ms: elapsed_ms,
                noise_lines_skipped: 0,
                notifications_seen: 0,
                initialize_result: None,
                config_read_result: None,
                configured_defaults: None,
                resolved_provider: None,
                writable_roots: None,
                diagnostic: Some(diag),
            };
        }
    };

    let mut stdin = child.stdin.take();
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();

    let stderr_buf = Arc::new(Mutex::new(Vec::<u8>::new()));
    let stderr_buf_clone = Arc::clone(&stderr_buf);
    let stderr_handle = stderr.map(|mut err_pipe| {
        thread::spawn(move || {
            let mut chunk = [0u8; 1024];
            loop {
                match err_pipe.read(&mut chunk) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => {
                        if let Ok(mut guard) = stderr_buf_clone.lock() {
                            guard.extend_from_slice(&chunk[..n]);
                            if guard.len() > DEFAULT_STDERR_TAIL_BYTES {
                                let drop_len = guard.len() - DEFAULT_STDERR_TAIL_BYTES;
                                guard.drain(..drop_len);
                            }
                        }
                    }
                }
            }
        })
    });

    let (tx, rx) = mpsc::channel::<StdoutEvent>();
    let stdout_handle = stdout.map(|out_pipe| {
        thread::spawn(move || {
            let mut reader = BufReader::with_capacity(64 * 1024, out_pipe);
            let mut line_buf = Vec::with_capacity(4096);
            loop {
                match read_bounded_line(&mut reader, &mut line_buf, DEFAULT_MAX_LINE_BYTES) {
                    Ok(None) | Err(_) => {
                        let _ = tx.send(StdoutEvent::Eof);
                        break;
                    }
                    Ok(Some(true)) => {
                        let _ = tx.send(StdoutEvent::LineTooLong);
                        break;
                    }
                    Ok(Some(false)) => {
                        let text = String::from_utf8_lossy(&line_buf);
                        let classified = classify_stdout_line(&text);
                        if tx.send(StdoutEvent::Line(Box::new(classified))).is_err() {
                            break;
                        }
                    }
                }
            }
        })
    });

    let get_stderr_tail = || -> Option<String> {
        stderr_buf
            .lock()
            .ok()
            .map(|b| String::from_utf8_lossy(&b).to_string())
            .filter(|s| !s.trim().is_empty())
    };

    // Send initialize request (id: 1)
    let init_payload = json!({
        "id": 1,
        "method": "initialize",
        "params": default_initialize_params()
    });
    if let Some(pipe) = stdin.as_mut() {
        let _ = writeln!(pipe, "{init_payload}");
        let _ = pipe.flush();
    }

    let mut noise_lines_skipped = 0usize;
    let mut notifications_seen = 0usize;

    let init_phase_started = Instant::now();
    let init_result = match wait_for_rpc_response(
        &rx,
        1,
        Duration::from_millis(init_timeout_ms),
        max_noise_lines,
        &mut noise_lines_skipped,
        &mut notifications_seen,
    ) {
        WaitOutcome::Response { result, error } => {
            if let Some(err_val) = error {
                let code = err_val.get("code").and_then(Value::as_i64);
                let msg = err_val
                    .get("message")
                    .and_then(Value::as_str)
                    .map(str::to_string);
                drop(stdin);
                terminate_probe_child(&mut child);
                if let Some(h) = stderr_handle {
                    let _ = h.join();
                }
                if let Some(h) = stdout_handle {
                    let _ = h.join();
                }
                let elapsed_ms = init_phase_started.elapsed().as_millis() as u64;
                let diag = diagnose_startup_failure(&StartupFailureInput {
                    phase: StartupPhase::Initialize,
                    elapsed_ms,
                    budget_ms: init_timeout_ms,
                    process_alive: true,
                    exit_code: None,
                    signal: None,
                    stderr_tail: get_stderr_tail(),
                    noise_lines_skipped,
                    notifications_seen,
                    rpc_error_code: code,
                    rpc_error_message: msg,
                    spawn_error: None,
                });
                return CodexStartupProbeResult {
                    status: ProbeStatus::ProtocolError,
                    phase: StartupPhase::Initialize,
                    initialize_ms: None,
                    config_read_ms: None,
                    total_ms: started.elapsed().as_millis() as u64,
                    noise_lines_skipped,
                    notifications_seen,
                    initialize_result: None,
                    config_read_result: None,
                    configured_defaults: None,
                    resolved_provider: None,
                    writable_roots: None,
                    diagnostic: Some(diag),
                };
            }
            result.unwrap_or(Value::Null)
        }
        WaitOutcome::Eof => {
            drop(stdin);
            thread::sleep(Duration::from_millis(20));
            let (_alive, exit_code, signal) = read_child_exit_info(&mut child);
            terminate_probe_child(&mut child);
            if let Some(h) = stderr_handle {
                let _ = h.join();
            }
            if let Some(h) = stdout_handle {
                let _ = h.join();
            }
            let elapsed_ms = init_phase_started.elapsed().as_millis() as u64;
            let diag = diagnose_startup_failure(&StartupFailureInput {
                phase: StartupPhase::Initialize,
                elapsed_ms,
                budget_ms: init_timeout_ms,
                process_alive: false,
                exit_code,
                signal,
                stderr_tail: get_stderr_tail(),
                noise_lines_skipped,
                notifications_seen,
                rpc_error_code: None,
                rpc_error_message: None,
                spawn_error: None,
            });
            return CodexStartupProbeResult {
                status: ProbeStatus::ProcessExited,
                phase: StartupPhase::Initialize,
                initialize_ms: None,
                config_read_ms: None,
                total_ms: started.elapsed().as_millis() as u64,
                noise_lines_skipped,
                notifications_seen,
                initialize_result: None,
                config_read_result: None,
                configured_defaults: None,
                resolved_provider: None,
                writable_roots: None,
                diagnostic: Some(diag),
            };
        }
        WaitOutcome::TimedOut => {
            let (alive, exit_code, signal) = read_child_exit_info(&mut child);
            drop(stdin);
            terminate_probe_child(&mut child);
            if let Some(h) = stderr_handle {
                let _ = h.join();
            }
            if let Some(h) = stdout_handle {
                let _ = h.join();
            }
            let elapsed_ms = init_phase_started.elapsed().as_millis() as u64;
            let status = if alive {
                ProbeStatus::TimedOut
            } else {
                ProbeStatus::ProcessExited
            };
            let diag = diagnose_startup_failure(&StartupFailureInput {
                phase: StartupPhase::Initialize,
                elapsed_ms: elapsed_ms.max(if alive { init_timeout_ms } else { 0 }),
                budget_ms: init_timeout_ms,
                process_alive: alive,
                exit_code,
                signal,
                stderr_tail: get_stderr_tail(),
                noise_lines_skipped,
                notifications_seen,
                rpc_error_code: None,
                rpc_error_message: None,
                spawn_error: None,
            });
            return CodexStartupProbeResult {
                status,
                phase: StartupPhase::Initialize,
                initialize_ms: None,
                config_read_ms: None,
                total_ms: started.elapsed().as_millis() as u64,
                noise_lines_skipped,
                notifications_seen,
                initialize_result: None,
                config_read_result: None,
                configured_defaults: None,
                resolved_provider: None,
                writable_roots: None,
                diagnostic: Some(diag),
            };
        }
        WaitOutcome::ProtocolViolation(reason) => {
            drop(stdin);
            terminate_probe_child(&mut child);
            if let Some(h) = stderr_handle {
                let _ = h.join();
            }
            if let Some(h) = stdout_handle {
                let _ = h.join();
            }
            let elapsed_ms = init_phase_started.elapsed().as_millis() as u64;
            let diag = diagnose_startup_failure(&StartupFailureInput {
                phase: StartupPhase::Initialize,
                elapsed_ms,
                budget_ms: init_timeout_ms,
                process_alive: true,
                exit_code: None,
                signal: None,
                stderr_tail: get_stderr_tail(),
                noise_lines_skipped,
                notifications_seen,
                rpc_error_code: None,
                rpc_error_message: Some(reason),
                spawn_error: None,
            });
            return CodexStartupProbeResult {
                status: ProbeStatus::ProtocolError,
                phase: StartupPhase::Initialize,
                initialize_ms: None,
                config_read_ms: None,
                total_ms: started.elapsed().as_millis() as u64,
                noise_lines_skipped,
                notifications_seen,
                initialize_result: None,
                config_read_result: None,
                configured_defaults: None,
                resolved_provider: None,
                writable_roots: None,
                diagnostic: Some(diag),
            };
        }
    };

    let initialize_ms = init_phase_started.elapsed().as_millis() as u64;

    // Send initialized notification
    if let Some(pipe) = stdin.as_mut() {
        let _ = writeln!(pipe, "{{\"method\":\"initialized\"}}");
        let _ = pipe.flush();
    }

    if !req.read_config {
        drop(stdin);
        terminate_probe_child(&mut child);
        if let Some(h) = stderr_handle {
            let _ = h.join();
        }
        if let Some(h) = stdout_handle {
            let _ = h.join();
        }
        return CodexStartupProbeResult {
            status: ProbeStatus::Ready,
            phase: StartupPhase::Complete,
            initialize_ms: Some(initialize_ms),
            config_read_ms: None,
            total_ms: started.elapsed().as_millis() as u64,
            noise_lines_skipped,
            notifications_seen,
            initialize_result: Some(init_result),
            config_read_result: None,
            configured_defaults: None,
            resolved_provider: None,
            writable_roots: None,
            diagnostic: None,
        };
    }

    // Send config/read request (id: 2)
    let cfg_params = match req.config_cwd.as_deref().or(req.cwd.as_deref()) {
        Some(cwd) => json!({ "cwd": cwd }),
        None => json!({}),
    };
    let cfg_payload = json!({
        "id": 2,
        "method": "config/read",
        "params": cfg_params
    });
    let cfg_phase_started = Instant::now();
    if let Some(pipe) = stdin.as_mut() {
        let _ = writeln!(pipe, "{cfg_payload}");
        let _ = pipe.flush();
    }

    match wait_for_rpc_response(
        &rx,
        2,
        Duration::from_millis(cfg_timeout_ms),
        max_noise_lines,
        &mut noise_lines_skipped,
        &mut notifications_seen,
    ) {
        WaitOutcome::Response { result, error } => {
            let config_read_ms = cfg_phase_started.elapsed().as_millis() as u64;
            drop(stdin);
            terminate_probe_child(&mut child);
            if let Some(h) = stderr_handle {
                let _ = h.join();
            }
            if let Some(h) = stdout_handle {
                let _ = h.join();
            }
            if let Some(err_val) = error {
                let code = err_val.get("code").and_then(Value::as_i64);
                let msg = err_val
                    .get("message")
                    .and_then(Value::as_str)
                    .map(str::to_string);
                let diag = diagnose_startup_failure(&StartupFailureInput {
                    phase: StartupPhase::ConfigRead,
                    elapsed_ms: config_read_ms,
                    budget_ms: cfg_timeout_ms,
                    process_alive: true,
                    exit_code: None,
                    signal: None,
                    stderr_tail: get_stderr_tail(),
                    noise_lines_skipped,
                    notifications_seen,
                    rpc_error_code: code,
                    rpc_error_message: msg,
                    spawn_error: None,
                });
                return CodexStartupProbeResult {
                    status: ProbeStatus::ProtocolError,
                    phase: StartupPhase::ConfigRead,
                    initialize_ms: Some(initialize_ms),
                    config_read_ms: Some(config_read_ms),
                    total_ms: started.elapsed().as_millis() as u64,
                    noise_lines_skipped,
                    notifications_seen,
                    initialize_result: Some(init_result),
                    config_read_result: None,
                    configured_defaults: None,
                    resolved_provider: None,
                    writable_roots: None,
                    diagnostic: Some(diag),
                };
            }
            let cfg_val = result.unwrap_or(Value::Null);
            match parse_config_read_response(&cfg_val, req.http_provider.as_deref()) {
                Ok(parsed) => CodexStartupProbeResult {
                    status: ProbeStatus::Ready,
                    phase: StartupPhase::Complete,
                    initialize_ms: Some(initialize_ms),
                    config_read_ms: Some(config_read_ms),
                    total_ms: started.elapsed().as_millis() as u64,
                    noise_lines_skipped,
                    notifications_seen,
                    initialize_result: Some(init_result),
                    config_read_result: Some(cfg_val),
                    configured_defaults: parsed.configured_defaults,
                    resolved_provider: Some(parsed.resolved_provider),
                    writable_roots: parsed.writable_roots,
                    diagnostic: None,
                },
                Err(parse_err) => {
                    let diag = diagnose_startup_failure(&StartupFailureInput {
                        phase: StartupPhase::ConfigRead,
                        elapsed_ms: config_read_ms,
                        budget_ms: cfg_timeout_ms,
                        process_alive: true,
                        exit_code: None,
                        signal: None,
                        stderr_tail: get_stderr_tail(),
                        noise_lines_skipped,
                        notifications_seen,
                        rpc_error_code: None,
                        rpc_error_message: Some(parse_err),
                        spawn_error: None,
                    });
                    CodexStartupProbeResult {
                        status: ProbeStatus::ProtocolError,
                        phase: StartupPhase::ConfigRead,
                        initialize_ms: Some(initialize_ms),
                        config_read_ms: Some(config_read_ms),
                        total_ms: started.elapsed().as_millis() as u64,
                        noise_lines_skipped,
                        notifications_seen,
                        initialize_result: Some(init_result),
                        config_read_result: Some(cfg_val),
                        configured_defaults: None,
                        resolved_provider: None,
                        writable_roots: None,
                        diagnostic: Some(diag),
                    }
                }
            }
        }
        WaitOutcome::Eof => {
            drop(stdin);
            thread::sleep(Duration::from_millis(20));
            let (_alive, exit_code, signal) = read_child_exit_info(&mut child);
            terminate_probe_child(&mut child);
            if let Some(h) = stderr_handle {
                let _ = h.join();
            }
            if let Some(h) = stdout_handle {
                let _ = h.join();
            }
            let elapsed_ms = cfg_phase_started.elapsed().as_millis() as u64;
            let diag = diagnose_startup_failure(&StartupFailureInput {
                phase: StartupPhase::ConfigRead,
                elapsed_ms,
                budget_ms: cfg_timeout_ms,
                process_alive: false,
                exit_code,
                signal,
                stderr_tail: get_stderr_tail(),
                noise_lines_skipped,
                notifications_seen,
                rpc_error_code: None,
                rpc_error_message: None,
                spawn_error: None,
            });
            CodexStartupProbeResult {
                status: ProbeStatus::ProcessExited,
                phase: StartupPhase::ConfigRead,
                initialize_ms: Some(initialize_ms),
                config_read_ms: None,
                total_ms: started.elapsed().as_millis() as u64,
                noise_lines_skipped,
                notifications_seen,
                initialize_result: Some(init_result),
                config_read_result: None,
                configured_defaults: None,
                resolved_provider: None,
                writable_roots: None,
                diagnostic: Some(diag),
            }
        }
        WaitOutcome::TimedOut => {
            let (alive, exit_code, signal) = read_child_exit_info(&mut child);
            drop(stdin);
            terminate_probe_child(&mut child);
            if let Some(h) = stderr_handle {
                let _ = h.join();
            }
            if let Some(h) = stdout_handle {
                let _ = h.join();
            }
            let elapsed_ms = cfg_phase_started.elapsed().as_millis() as u64;
            let status = if alive {
                ProbeStatus::TimedOut
            } else {
                ProbeStatus::ProcessExited
            };
            let diag = diagnose_startup_failure(&StartupFailureInput {
                phase: StartupPhase::ConfigRead,
                elapsed_ms: elapsed_ms.max(if alive { cfg_timeout_ms } else { 0 }),
                budget_ms: cfg_timeout_ms,
                process_alive: alive,
                exit_code,
                signal,
                stderr_tail: get_stderr_tail(),
                noise_lines_skipped,
                notifications_seen,
                rpc_error_code: None,
                rpc_error_message: None,
                spawn_error: None,
            });
            CodexStartupProbeResult {
                status,
                phase: StartupPhase::ConfigRead,
                initialize_ms: Some(initialize_ms),
                config_read_ms: None,
                total_ms: started.elapsed().as_millis() as u64,
                noise_lines_skipped,
                notifications_seen,
                initialize_result: Some(init_result),
                config_read_result: None,
                configured_defaults: None,
                resolved_provider: None,
                writable_roots: None,
                diagnostic: Some(diag),
            }
        }
        WaitOutcome::ProtocolViolation(reason) => {
            drop(stdin);
            terminate_probe_child(&mut child);
            if let Some(h) = stderr_handle {
                let _ = h.join();
            }
            if let Some(h) = stdout_handle {
                let _ = h.join();
            }
            let elapsed_ms = cfg_phase_started.elapsed().as_millis() as u64;
            let diag = diagnose_startup_failure(&StartupFailureInput {
                phase: StartupPhase::ConfigRead,
                elapsed_ms,
                budget_ms: cfg_timeout_ms,
                process_alive: true,
                exit_code: None,
                signal: None,
                stderr_tail: get_stderr_tail(),
                noise_lines_skipped,
                notifications_seen,
                rpc_error_code: None,
                rpc_error_message: Some(reason),
                spawn_error: None,
            });
            CodexStartupProbeResult {
                status: ProbeStatus::ProtocolError,
                phase: StartupPhase::ConfigRead,
                initialize_ms: Some(initialize_ms),
                config_read_ms: None,
                total_ms: started.elapsed().as_millis() as u64,
                noise_lines_skipped,
                notifications_seen,
                initialize_result: Some(init_result),
                config_read_result: None,
                configured_defaults: None,
                resolved_provider: None,
                writable_roots: None,
                diagnostic: Some(diag),
            }
        }
    }
}

enum WaitOutcome {
    Response {
        result: Option<Value>,
        error: Option<Value>,
    },
    Eof,
    TimedOut,
    ProtocolViolation(String),
}

fn wait_for_rpc_response(
    rx: &mpsc::Receiver<StdoutEvent>,
    expected_id: u64,
    timeout: Duration,
    max_noise_lines: usize,
    noise_lines_skipped: &mut usize,
    notifications_seen: &mut usize,
) -> WaitOutcome {
    let deadline = Instant::now() + timeout;
    loop {
        let now = Instant::now();
        if now >= deadline {
            return WaitOutcome::TimedOut;
        }
        let remaining = deadline - now;
        match rx.recv_timeout(remaining) {
            Ok(StdoutEvent::Line(boxed)) => match *boxed {
                StdoutLineClassification::Empty => continue,
                StdoutLineClassification::NoiseLine { .. }
                | StdoutLineClassification::InvalidJsonObject { .. } => {
                    *noise_lines_skipped += 1;
                    if *noise_lines_skipped > max_noise_lines {
                        return WaitOutcome::ProtocolViolation(
                            "exceeded maximum non-JSON startup noise lines".to_string(),
                        );
                    }
                }
                StdoutLineClassification::JsonRpcNotification { .. }
                | StdoutLineClassification::JsonRpcServerRequest { .. } => {
                    *notifications_seen += 1;
                }
                StdoutLineClassification::JsonRpcResponse { id, result, error } => {
                    if json_id_matches(&id, expected_id) {
                        return WaitOutcome::Response { result, error };
                    }
                }
            },
            Ok(StdoutEvent::LineTooLong) => {
                return WaitOutcome::ProtocolViolation("stdout line exceeded size limit".into());
            }
            Ok(StdoutEvent::Eof) | Err(mpsc::RecvTimeoutError::Disconnected) => {
                return WaitOutcome::Eof;
            }
            Err(mpsc::RecvTimeoutError::Timeout) => return WaitOutcome::TimedOut,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plan_config_read_never_clamps_to_3s_on_cold_start() {
        let plan_default = plan_codex_startup(None, true, StartupPhase::ConfigRead);
        assert_eq!(
            plan_default.effective_timeout_ms,
            Some(DEFAULT_CONFIG_READ_COLD_START_TIMEOUT_MS)
        );
        assert!(plan_default.effective_timeout_ms.unwrap() >= 15_000);
        assert_eq!(plan_default.slow_warning_threshold_ms, 3_000);

        let plan_large = plan_codex_startup(Some(30_000), true, StartupPhase::ConfigRead);
        assert_eq!(plan_large.effective_timeout_ms, Some(30_000));

        let plan_warm = plan_codex_startup(None, false, StartupPhase::ConfigRead);
        assert_eq!(
            plan_warm.effective_timeout_ms,
            Some(DEFAULT_CONFIG_READ_WARM_TIMEOUT_MS)
        );
    }

    #[test]
    fn classify_stdout_distinguishes_json_rpc_and_noise_with_redaction() {
        assert_eq!(classify_stdout_line("  \r\n"), StdoutLineClassification::Empty);

        let noise = classify_stdout_line(
            "INFO starting codex with Bearer secret_abc123 and sk-proj-99999999999",
        );
        match noise {
            StdoutLineClassification::NoiseLine {
                noise_kind,
                preview,
            } => {
                assert_eq!(noise_kind, NoiseKind::LogLine);
                assert!(!preview.contains("secret_abc123"));
                assert!(!preview.contains("sk-proj-99999999999"));
                assert!(preview.contains("Bearer [REDACTED]"));
                assert!(preview.contains("[REDACTED_KEY]"));
            }
            other => panic!("expected NoiseLine, got {other:?}"),
        }

        let resp = classify_stdout_line("\u{feff}{\"id\":2,\"result\":{\"config\":{}}}\n");
        match resp {
            StdoutLineClassification::JsonRpcResponse { id, result, error } => {
                assert_eq!(id, json!(2));
                assert!(result.is_some());
                assert!(error.is_none());
            }
            other => panic!("expected JsonRpcResponse, got {other:?}"),
        }
    }

    #[test]
    fn parse_config_read_resolves_http_and_custom_providers() {
        let openai = parse_config_read_response(
            &json!({ "config": { "model": "gpt-5.4", "model_provider": null } }),
            Some("dravion_openai_https"),
        )
        .expect("valid default openai config");
        assert_eq!(openai.resolved_provider, "dravion_openai_https");
        assert_eq!(openai.raw_model_provider, "openai");
        assert_eq!(
            openai.configured_defaults.as_ref().and_then(|d| d.model.as_deref()),
            Some("gpt-5.4")
        );

        let custom = parse_config_read_response(
            &json!({ "config": { "model_provider": "custom-gw", "sandbox_workspace_write": { "writable_roots": ["/tmp/a"] } } }),
            Some("dravion_openai_https"),
        )
        .expect("valid custom provider config");
        assert_eq!(custom.resolved_provider, "custom-gw");
        assert_eq!(custom.writable_roots, Some(vec!["/tmp/a".to_string()]));

        assert!(parse_config_read_response(&json!({}), Some("dravion_openai_https")).is_err());
        assert!(
            parse_config_read_response(
                &json!({ "config": { "model_provider": "" } }),
                Some("dravion_openai_https")
            )
            .is_err()
        );
    }

    #[test]
    fn diagnose_distinguishes_cold_start_slow_exit_and_genuine_timeout() {
        let slow = diagnose_startup_failure(&StartupFailureInput {
            phase: StartupPhase::ConfigRead,
            elapsed_ms: 3_500,
            budget_ms: 15_000,
            process_alive: true,
            exit_code: None,
            signal: None,
            stderr_tail: None,
            noise_lines_skipped: 2,
            notifications_seen: 1,
            rpc_error_code: None,
            rpc_error_message: None,
            spawn_error: None,
        });
        assert_eq!(slow.kind, StartupDiagnosticKind::ColdStartSlow);
        assert!(slow.keep_waiting);

        let exited = diagnose_startup_failure(&StartupFailureInput {
            phase: StartupPhase::ConfigRead,
            elapsed_ms: 400,
            budget_ms: 15_000,
            process_alive: false,
            exit_code: Some(1),
            signal: None,
            stderr_tail: Some("fatal: auth failed OPENAI_API_KEY=sk-1234567890".into()),
            noise_lines_skipped: 0,
            notifications_seen: 0,
            rpc_error_code: None,
            rpc_error_message: None,
            spawn_error: None,
        });
        assert_eq!(exited.kind, StartupDiagnosticKind::ProcessExited);
        assert!(!exited.keep_waiting);
        assert!(!exited.summary.contains("sk-1234567890"));

        let timeout = diagnose_startup_failure(&StartupFailureInput {
            phase: StartupPhase::ConfigRead,
            elapsed_ms: 15_000,
            budget_ms: 15_000,
            process_alive: true,
            exit_code: None,
            signal: None,
            stderr_tail: None,
            noise_lines_skipped: 1,
            notifications_seen: 0,
            rpc_error_code: None,
            rpc_error_message: None,
            spawn_error: None,
        });
        assert_eq!(timeout.kind, StartupDiagnosticKind::GenuineTimeout);
        assert!(!timeout.keep_waiting);
    }

    #[cfg(unix)]
    #[test]
    fn probe_handles_slow_cold_start_noise_exit_and_timeout() {
        // 1. Slow cold start (>300ms) + non-JSON noise lines -> Ready
        let script_slow = r#"
echo "INFO booting fake codex with Bearer supersecret123"
read line1
sleep 0.15
echo '{"method":"codex/boot","params":{"step":1}}'
echo '{"id":1,"result":{"serverInfo":{"name":"fake-codex"}}}'
read line2
read line3
echo "WARN slow config load..."
sleep 0.2
echo '{"id":2,"result":{"config":{"model":"gpt-5.4","model_provider":null}}}'
sleep 5
"#;
        let res = run_codex_startup_probe(&CodexStartupProbeRequest {
            program: "/bin/sh".into(),
            args: vec!["-c".into(), script_slow.into()],
            cwd: None,
            env: BTreeMap::new(),
            initialize_timeout_ms: Some(3_000),
            config_read_timeout_ms: Some(3_000),
            read_config: true,
            config_cwd: Some("/tmp".into()),
            http_provider: Some("dravion_openai_https".into()),
            max_noise_lines: None,
        });
        assert_eq!(res.status, ProbeStatus::Ready, "probe failed: {res:?}");
        assert_eq!(res.noise_lines_skipped, 2);
        assert_eq!(res.notifications_seen, 1);
        assert_eq!(res.resolved_provider.as_deref(), Some("dravion_openai_https"));

        // 2. Process exits during config/read -> ProcessExited
        let script_exit = r#"
read line1
echo '{"id":1,"result":{}}'
read line2
read line3
echo "boom: config parse error" >&2
exit 42
"#;
        let res_exit = run_codex_startup_probe(&CodexStartupProbeRequest {
            program: "/bin/sh".into(),
            args: vec!["-c".into(), script_exit.into()],
            cwd: None,
            env: BTreeMap::new(),
            initialize_timeout_ms: Some(3_000),
            config_read_timeout_ms: Some(3_000),
            read_config: true,
            config_cwd: None,
            http_provider: None,
            max_noise_lines: None,
        });
        assert_eq!(res_exit.status, ProbeStatus::ProcessExited);
        assert_eq!(res_exit.phase, StartupPhase::ConfigRead);
        assert_eq!(
            res_exit.diagnostic.as_ref().map(|d| d.kind),
            Some(StartupDiagnosticKind::ProcessExited)
        );

        // 3. Genuine timeout during config/read -> TimedOut
        let script_hang = r#"
read line1
echo '{"id":1,"result":{}}'
sleep 10
"#;
        let res_timeout = run_codex_startup_probe(&CodexStartupProbeRequest {
            program: "/bin/sh".into(),
            args: vec!["-c".into(), script_hang.into()],
            cwd: None,
            env: BTreeMap::new(),
            initialize_timeout_ms: Some(3_000),
            config_read_timeout_ms: Some(200),
            read_config: true,
            config_cwd: None,
            http_provider: None,
            max_noise_lines: None,
        });
        assert_eq!(res_timeout.status, ProbeStatus::TimedOut);
        assert_eq!(res_timeout.phase, StartupPhase::ConfigRead);
        assert_eq!(
            res_timeout.diagnostic.as_ref().map(|d| d.kind),
            Some(StartupDiagnosticKind::GenuineTimeout)
        );
    }

    #[test]
    fn initialize_params_use_official_codex_client_identity() {
        let params = default_initialize_params();
        let client_info = params
            .get("clientInfo")
            .and_then(Value::as_object)
            .expect("clientInfo object");
        assert_eq!(
            client_info.get("name").and_then(Value::as_str),
            Some(CODEX_OFFICIAL_CLIENT_NAME)
        );
        assert_eq!(
            client_info.get("title").and_then(Value::as_str),
            Some(CODEX_OFFICIAL_CLIENT_TITLE)
        );
        assert_ne!(
            client_info.get("name").and_then(Value::as_str),
            Some("tavro_desktop")
        );

        let plan = plan_codex_startup(Some(15_000), true, StartupPhase::Initialize);
        assert_eq!(
            plan.initialize_params
                .pointer("/clientInfo/name")
                .and_then(Value::as_str),
            Some("codex_cli_rs")
        );
    }

    #[cfg(unix)]
    #[test]
    fn probe_sends_official_codex_client_name_in_initialize_request() {
        let script = r#"
read line1
case "$line1" in
  *'"name":"codex_cli_rs"'*)
    echo '{"id":1,"result":{"userAgent":"codex_cli_rs/0.177.4"}}'
    ;;
  *)
    echo '{"id":1,"error":{"code":-32000,"message":"This account only allows Codex official clients"}}'
    ;;
esac
sleep 1
"#;
        let res = run_codex_startup_probe(&CodexStartupProbeRequest {
            program: "/bin/sh".into(),
            args: vec!["-c".into(), script.into()],
            cwd: None,
            env: BTreeMap::new(),
            initialize_timeout_ms: Some(3_000),
            config_read_timeout_ms: None,
            read_config: false,
            config_cwd: None,
            http_provider: None,
            max_noise_lines: None,
        });
        assert_eq!(res.status, ProbeStatus::Ready, "probe failed: {res:?}");
    }
}
