use bytes::Bytes;
use futures_util::stream;
use http_body_util::{
    BodyExt, Full, Limited, StreamBody,
    combinators::UnsyncBoxBody,
};
use hyper::body::{Frame, Incoming};
use hyper::header::{HeaderName, HeaderValue};
use hyper::server::conn::http1;
use hyper::service::service_fn;
use hyper::{Method, Request, Response, StatusCode};
use hyper_util::rt::{TokioIo, TokioTimer};
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::convert::Infallible;
use std::io::{self, Write};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{Notify, Semaphore, watch};
use tokio::task::JoinSet;

const MAX_REQUEST_BYTES: usize = 32 * 1024 * 1024;
const MAX_ERROR_BYTES: usize = 64 * 1024;
const MAX_NATIVE_RESPONSE_BYTES: usize = 32 * 1024 * 1024;
const MAX_BRIDGE_ROUTES: usize = 512;
const MAX_DENIED_TURNS: usize = 128;
const MAX_CONNECTIONS: usize = 64;
const MODEL_REQUEST_TIMEOUT_MS: u64 = 10 * 60_000;
const CODEX_OFFICIAL_CLIENTS_ONLY: &str = "This account only allows Codex official clients";
const ANTHROPIC_PASSTHROUGH_HEADERS: [&str; 4] =
    ["user-agent", "anthropic-beta", "x-app", "anthropic-version"];
const RESPONSES_PASSTHROUGH_HEADERS: [&str; 10] = [
    "user-agent",
    "originator",
    "openai-beta",
    "version",
    "session_id",
    "session-id",
    "thread-id",
    "conversation_id",
    "x-client-request-id",
    "x-responsesapi-include-timing-metrics",
];

type ResBody = UnsyncBoxBody<Bytes, io::Error>;

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct RouteConfig {
    id: String,
    token: String,
    mode: String,
    protocol: String,
    route_protocol: String,
    #[serde(default, rename = "baseURL")]
    base_url: Option<String>,
    #[serde(default)]
    key: Option<String>,
    #[serde(default)]
    bearer: bool,
    #[serde(default)]
    custom_headers: BTreeMap<String, String>,
    #[serde(default, rename = "delegateBaseURL")]
    delegate_base_url: Option<String>,
    #[serde(default)]
    delegate_secret: Option<String>,
    #[serde(default, rename = "proxyURL")]
    proxy_url: Option<String>,
    #[serde(default, rename = "proxyBypass")]
    proxy_bypass: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "kebab-case")]
enum ControlCommand {
    Register { route: Box<RouteConfig> },
    Close,
}

struct BoundedTurns {
    entries: VecDeque<String>,
    seen: HashSet<String>,
}

impl BoundedTurns {
    fn new() -> Self {
        Self {
            entries: VecDeque::with_capacity(MAX_DENIED_TURNS),
            seen: HashSet::with_capacity(MAX_DENIED_TURNS),
        }
    }

    fn contains(&self, key: &str) -> bool {
        self.seen.contains(key)
    }

    fn insert(&mut self, key: String) {
        if self.seen.contains(&key) {
            return;
        }
        while self.entries.len() >= MAX_DENIED_TURNS {
            if let Some(oldest) = self.entries.pop_front() {
                self.seen.remove(&oldest);
            }
        }
        self.entries.push_back(key.clone());
        self.seen.insert(key);
    }
}

struct BridgeState {
    routes: Mutex<HashMap<String, Arc<RouteConfig>>>,
    route_notify: Notify,
    denied_turns: Mutex<BoundedTurns>,
    client: reqwest::Client,
    local_client: reqwest::Client,
    proxy_clients: Mutex<HashMap<String, reqwest::Client>>,
    expected_host: String,
}

struct ProtocolFailure {
    status: StatusCode,
    message: String,
}

fn full_body(data: impl Into<Bytes>) -> ResBody {
    Full::new(data.into())
        .map_err(|never| match never {})
        .boxed_unsync()
}

fn stream_body(
    body: impl futures_util::Stream<Item = Result<Frame<Bytes>, io::Error>> + Send + 'static,
) -> ResBody {
    StreamBody::new(body).boxed_unsync()
}

fn error_payload(route_protocol: &str, message: &str) -> Value {
    if route_protocol == "responses" {
        json!({
            "type": "error",
            "code": "model_protocol_error",
            "message": message,
            "error": { "type": "api_error", "message": message }
        })
    } else {
        json!({
            "type": "error",
            "error": { "type": "api_error", "message": message }
        })
    }
}

fn error_response(route_protocol: &str, status: StatusCode, message: String) -> Response<ResBody> {
    let payload = error_payload(route_protocol, &message);
    let body = serde_json::to_vec(&payload).unwrap_or_else(|_| b"{}".to_vec());
    Response::builder()
        .status(status)
        .header("content-type", "application/json")
        .body(full_body(body))
        .unwrap_or_else(|_| Response::new(full_body(Bytes::new())))
}

fn error_frame(route_protocol: &str, message: &str) -> Bytes {
    let payload = error_payload(route_protocol, message);
    let serialized = serde_json::to_string(&payload).unwrap_or_else(|_| "{}".to_string());
    Bytes::from(format!("event: error\ndata: {serialized}\n\n"))
}

fn redact_secret(output: &mut String, secret: Option<&str>) {
    if let Some(secret) = secret.filter(|secret| !secret.is_empty()) {
        *output = output.replace(secret, "[redacted]");
    }
}

fn redact_url_credentials(text: &str) -> String {
    let mut output = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(scheme_end) = rest.find("://") {
        let after = scheme_end + 3;
        let (prefix, tail) = rest.split_at(after);
        output.push_str(prefix);
        let authority_end = tail
            .find(|ch: char| {
                ch.is_whitespace() || matches!(ch, '/' | '?' | '#' | ')' | '(' | '"' | '\'' | '<' | '>')
            })
            .unwrap_or(tail.len());
        let (authority, remainder) = tail.split_at(authority_end);
        if let Some(at) = authority.rfind('@') {
            output.push_str("[redacted]");
            output.push_str(&authority[at..]);
        } else {
            output.push_str(authority);
        }
        rest = remainder;
    }
    output.push_str(rest);
    output
}

fn redact(text: &str, route: &RouteConfig) -> String {
    let mut output = text.to_string();
    redact_secret(&mut output, route.key.as_deref());
    redact_secret(&mut output, Some(route.token.as_str()));
    redact_secret(&mut output, route.delegate_secret.as_deref());
    if let Some(proxy_url) = route.proxy_url.as_deref().filter(|url| !url.is_empty()) {
        redact_secret(&mut output, Some(proxy_url));
        if let Some((_, after_scheme)) = proxy_url.split_once("://")
            && let Some((userinfo, _)) = after_scheme.split_once('@')
        {
            redact_secret(&mut output, Some(userinfo));
            if let Some((_, password)) = userinfo.split_once(':') {
                redact_secret(&mut output, Some(password));
            }
        }
    }
    redact_url_credentials(&output)
}

fn format_error_chain(error: &(dyn std::error::Error + 'static)) -> String {
    let mut message = error.to_string();
    let mut source = error.source();
    for _ in 0..16 {
        let Some(cause) = source else { break };
        let cause_message = cause.to_string();
        if !cause_message.is_empty() && !message.contains(&cause_message) {
            message.push_str(": ");
            message.push_str(&cause_message);
        }
        source = cause.source();
    }
    message
}

fn request_has_origin(headers: &hyper::HeaderMap) -> bool {
    headers
        .get("origin")
        .is_some_and(|value| !value.is_empty())
}

fn constant_time_eq(left: &[u8], right: &[u8]) -> bool {
    if left.len() != right.len() {
        return false;
    }
    let mut diff = 0u8;
    for (a, b) in left.iter().zip(right.iter()) {
        diff |= a ^ b;
    }
    diff == 0
}

fn header_string(headers: &hyper::HeaderMap, name: &str) -> Option<String> {
    headers
        .get(name)
        .and_then(|value| value.to_str().ok())
        .map(ToString::to_string)
}

const HOP_BY_HOP_HEADERS: [&str; 9] = [
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "proxy-connection",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
];

fn is_forbidden_upstream_header(lower: &str) -> bool {
    lower == "host" || lower == "content-length" || HOP_BY_HOP_HEADERS.contains(&lower)
}

fn connection_header_tokens(headers: &hyper::HeaderMap) -> HashSet<String> {
    let mut tokens = HashSet::new();
    for value in headers.get_all(hyper::header::CONNECTION) {
        let Ok(text) = value.to_str() else { continue };
        for token in text.split(',') {
            let token = token.trim().to_ascii_lowercase();
            if !token.is_empty() {
                tokens.insert(token);
            }
        }
    }
    tokens
}

fn insert_allowed_custom_headers(
    headers: &mut hyper::HeaderMap,
    custom_headers: &BTreeMap<String, String>,
    connection_tokens: &HashSet<String>,
) {
    for (name, value) in custom_headers {
        let lower = name.to_ascii_lowercase();
        if is_forbidden_upstream_header(&lower) || connection_tokens.contains(&lower) {
            continue;
        }
        if let (Ok(name), Ok(value)) = (
            HeaderName::from_bytes(name.as_bytes()),
            HeaderValue::from_str(value),
        ) {
            headers.insert(name, value);
        }
    }
}

fn sanitize_accept_encoding(raw: &str) -> Option<HeaderValue> {
    let raw = raw.trim();
    if raw.is_empty() {
        return None;
    }
    for part in raw.split(',') {
        let token = part.split(';').next().unwrap_or_default().trim();
        if token.is_empty() {
            return None;
        }
        let lower = token.to_ascii_lowercase();
        if !matches!(lower.as_str(), "gzip" | "deflate" | "br" | "zstd" | "identity") {
            return None;
        }
    }
    HeaderValue::from_str(raw).ok()
}

fn hex_encode(bytes: &[u8]) -> String {
    let mut output = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        output.push_str(&format!("{byte:02x}"));
    }
    output
}

fn is_lower_hex_64(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn is_cc_switch_model_id(value: &Value) -> bool {
    let Some(text) = value.as_str() else {
        return false;
    };
    let utf16_len = text.encode_utf16().count();
    utf16_len > 0
        && utf16_len <= 512
        && text.trim() == text
        && !text.contains("://")
        && !text.chars().any(|ch| ch.is_control())
}

fn assert_json_structure_within_limits(text: &str) -> Result<(), String> {
    let mut tokens = 0usize;
    let mut depth = 0usize;
    let mut in_string = false;
    let mut escaped = false;
    for ch in text.chars() {
        if in_string {
            if escaped {
                escaped = false;
                continue;
            }
            if ch == '\\' {
                escaped = true;
            } else if ch == '"' {
                in_string = false;
            }
            continue;
        }
        match ch {
            '"' => in_string = true,
            '{' | '[' => {
                depth += 1;
                tokens += 1;
                if depth > 128 {
                    return Err("JSON nesting exceeds 128 levels".to_string());
                }
                if tokens > 1_000_000 {
                    return Err("JSON structure exceeds 1000000 tokens".to_string());
                }
            }
            '}' | ']' => {
                depth = depth.saturating_sub(1);
                tokens += 1;
                if tokens > 1_000_000 {
                    return Err("JSON structure exceeds 1000000 tokens".to_string());
                }
            }
            ',' | ':' => {
                tokens += 1;
                if tokens > 1_000_000 {
                    return Err("JSON structure exceeds 1000000 tokens".to_string());
                }
            }
            _ => {}
        }
    }
    Ok(())
}

fn parse_body_model(body: &[u8]) -> Result<(Value, String), ProtocolFailure> {
    let text = std::str::from_utf8(body).map_err(|_| ProtocolFailure {
        status: StatusCode::BAD_REQUEST,
        message: "Invalid model request JSON.".to_string(),
    })?;
    if let Err(message) = assert_json_structure_within_limits(text) {
        return Err(ProtocolFailure {
            status: StatusCode::BAD_GATEWAY,
            message,
        });
    }
    let parsed: Value = serde_json::from_str(text).map_err(|_| ProtocolFailure {
        status: StatusCode::BAD_REQUEST,
        message: "Invalid model request JSON.".to_string(),
    })?;
    if !parsed.is_object() {
        return Err(ProtocolFailure {
            status: StatusCode::BAD_REQUEST,
            message: "Invalid model request JSON.".to_string(),
        });
    }
    let model = parsed.get("model").cloned().unwrap_or(Value::Null);
    if !is_cc_switch_model_id(&model) {
        return Err(ProtocolFailure {
            status: StatusCode::BAD_REQUEST,
            message: "Invalid selected model ID.".to_string(),
        });
    }
    Ok((
        parsed,
        model.as_str().unwrap_or_default().to_string(),
    ))
}

fn codex_turn_key(
    headers: &hyper::HeaderMap,
    pathname: &str,
    model: &str,
) -> Option<String> {
    let metadata = headers.get("x-codex-turn-metadata")?.to_str().ok()?;
    let parsed: Value = serde_json::from_str(metadata).ok()?;
    let object = parsed.as_object()?;
    let thread = object.get("thread_id")?.as_str()?;
    let turn = object.get("turn_id")?.as_str()?;
    if thread.trim().is_empty() || turn.trim().is_empty() {
        return None;
    }
    let encoded =
        serde_json::to_string(&[pathname, model, thread, turn]).ok()?;
    let digest = Sha256::digest(encoded.as_bytes());
    Some(hex_encode(&digest))
}

fn is_responses_passthrough(name: &str) -> bool {
    name.starts_with("x-codex-") || name.starts_with("x-openai-")
}

fn build_bridge_upstream_headers(
    route: &RouteConfig,
    native: bool,
    request_headers: &hyper::HeaderMap,
    content_type: Option<&str>,
    accept: Option<&str>,
) -> hyper::HeaderMap {
    let mut headers = hyper::HeaderMap::new();
    let connection_tokens = connection_header_tokens(request_headers);
    insert_allowed_custom_headers(&mut headers, &route.custom_headers, &connection_tokens);
    let key = route.key.as_deref().unwrap_or_default();
    match route.protocol.as_str() {
        "anthropic" => {
            if route.bearer {
                if let Ok(value) = HeaderValue::from_str(&format!("Bearer {key}")) {
                    headers.insert(hyper::header::AUTHORIZATION, value);
                }
            } else if let Ok(value) = HeaderValue::from_str(key) {
                headers.insert(HeaderName::from_static("x-api-key"), value);
            }
            headers.insert(
                HeaderName::from_static("anthropic-version"),
                HeaderValue::from_static("2023-06-01"),
            );
        }
        "gemini" => {
            if let Ok(value) = HeaderValue::from_str(key) {
                headers.insert(HeaderName::from_static("x-goog-api-key"), value);
            }
        }
        _ => {
            if let Ok(value) = HeaderValue::from_str(&format!("Bearer {key}")) {
                headers.insert(hyper::header::AUTHORIZATION, value);
            }
        }
    }
    if native && (route.route_protocol == "anthropic" || route.route_protocol == "responses") {
        let names: &[&str] = if route.route_protocol == "anthropic" {
            &ANTHROPIC_PASSTHROUGH_HEADERS
        } else {
            &RESPONSES_PASSTHROUGH_HEADERS
        };
        for name in names {
            if is_forbidden_upstream_header(name) || connection_tokens.contains(*name) {
                continue;
            }
            let Some(value) = header_string(request_headers, name).filter(|v| !v.trim().is_empty())
            else {
                continue;
            };
            if let (Ok(header_name), Ok(header_value)) = (
                HeaderName::from_bytes(name.as_bytes()),
                HeaderValue::from_str(&value),
            ) {
                headers.insert(header_name, header_value);
            }
        }
        if route.route_protocol == "responses" {
            for (name, value) in request_headers.iter() {
                let lower = name.as_str().to_ascii_lowercase();
                if !is_responses_passthrough(&lower)
                    || is_forbidden_upstream_header(&lower)
                    || connection_tokens.contains(&lower)
                {
                    continue;
                }
                let Ok(text) = value.to_str() else { continue };
                if text.trim().is_empty() {
                    continue;
                }
                headers.insert(name.clone(), value.clone());
            }
        }
        if let Some(value) = header_string(request_headers, "accept-encoding")
            .and_then(|raw| sanitize_accept_encoding(&raw))
        {
            headers.insert(HeaderName::from_static("accept-encoding"), value);
        }
    }
    let content_type = content_type
        .filter(|v| !v.trim().is_empty())
        .unwrap_or("application/json");
    if let Ok(value) = HeaderValue::from_str(content_type) {
        headers.insert(hyper::header::CONTENT_TYPE, value);
    }
    let accept = accept
        .filter(|v| !v.trim().is_empty())
        .unwrap_or("text/event-stream");
    if let Ok(value) = HeaderValue::from_str(accept) {
        headers.insert(hyper::header::ACCEPT, value);
    }
    headers
}

fn bridge_api_endpoint(route: &RouteConfig, model: &str) -> Result<reqwest::Url, String> {
    let base_url = route
        .base_url
        .as_deref()
        .ok_or_else(|| "Model provider base URL is missing.".to_string())?;
    let parsed = reqwest::Url::parse(base_url).map_err(|error| error.to_string())?;
    let pathname = parsed.path();
    if route.protocol == "gemini" {
        let has_version = pathname.ends_with("/v1")
            || pathname.ends_with("/v1/")
            || pathname.ends_with("/v1alpha")
            || pathname.ends_with("/v1alpha/")
            || pathname.ends_with("/v1beta")
            || pathname.ends_with("/v1beta/");
        let version = if has_version { "" } else { "/v1beta" };
        let url = format!(
            "{}{}/models/{}:streamGenerateContent?alt=sse",
            base_url,
            version,
            url_encode_component(model)
        );
        return reqwest::Url::parse(&url).map_err(|error| error.to_string());
    }
    let version = if route.protocol == "anthropic" || pathname == "/" {
        "/v1"
    } else {
        ""
    };
    let suffix = match route.protocol.as_str() {
        "anthropic" => "/messages",
        "responses" => "/responses",
        _ => "/chat/completions",
    };
    reqwest::Url::parse(&format!("{base_url}{version}{suffix}")).map_err(|error| error.to_string())
}

fn url_encode_component(value: &str) -> String {
    let mut output = String::new();
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~') {
            output.push(byte as char);
        } else {
            output.push_str(&format!("%{byte:02X}"));
        }
    }
    output
}

fn gemini_native_endpoint(route: &RouteConfig, upstream_path: &str) -> Result<String, String> {
    let base_url = route
        .base_url
        .as_deref()
        .ok_or_else(|| "Model provider base URL is missing.".to_string())?;
    let parsed = reqwest::Url::parse(base_url).map_err(|error| error.to_string())?;
    let base_without_slash = base_url.trim_end_matches('/');
    let normalized = if upstream_path.starts_with('/') {
        upstream_path.to_string()
    } else {
        format!("/{upstream_path}")
    };
    let pathname = parsed.path();
    let has_version = pathname.ends_with("/v1")
        || pathname.ends_with("/v1/")
        || pathname.ends_with("/v1alpha")
        || pathname.ends_with("/v1alpha/")
        || pathname.ends_with("/v1beta")
        || pathname.ends_with("/v1beta/");
    if has_version {
        let stripped = ["/v1beta", "/v1alpha", "/v1"]
            .iter()
            .find_map(|prefix| {
                if normalized == *prefix {
                    Some(String::new())
                } else {
                    normalized
                        .strip_prefix(&format!("{prefix}/"))
                        .map(|rest| format!("/{rest}"))
                }
            })
            .unwrap_or(normalized);
        Ok(format!("{base_without_slash}{stripped}"))
    } else {
        Ok(format!("{base_without_slash}{normalized}"))
    }
}

fn request_body_failure(error: &(dyn std::error::Error + 'static)) -> ProtocolFailure {
    if error.downcast_ref::<http_body_util::LengthLimitError>().is_some() {
        ProtocolFailure {
            status: StatusCode::PAYLOAD_TOO_LARGE,
            message: "Model request is too large.".to_string(),
        }
    } else {
        ProtocolFailure {
            status: StatusCode::BAD_REQUEST,
            message: "Invalid model request body.".to_string(),
        }
    }
}

async fn read_request_body(body: Incoming) -> Result<Bytes, ProtocolFailure> {
    match Limited::new(body, MAX_REQUEST_BYTES).collect().await {
        Ok(collected) => Ok(collected.to_bytes()),
        Err(error) => Err(request_body_failure(&*error)),
    }
}

fn extra_ca_cert_paths_from_env() -> Vec<std::path::PathBuf> {
    let mut paths = Vec::new();
    for key in ["SSL_CERT_FILE", "NODE_EXTRA_CA_CERTS"] {
        if let Some(value) = std::env::var_os(key)
            && !value.is_empty()
        {
            let path = std::path::PathBuf::from(value);
            if !paths.contains(&path) {
                paths.push(path);
            }
        }
    }
    paths
}

fn load_extra_root_certificates(paths: &[std::path::PathBuf]) -> Vec<reqwest::Certificate> {
    let mut certs = Vec::new();
    for path in paths {
        let Ok(pem) = std::fs::read(path) else {
            continue;
        };
        if let Ok(bundle) = reqwest::Certificate::from_pem_bundle(&pem) {
            certs.extend(bundle);
        }
    }
    certs
}

fn apply_tls_root_certificates(
    mut builder: reqwest::ClientBuilder,
    extra_ca_paths: &[std::path::PathBuf],
) -> reqwest::ClientBuilder {
    // Keep OS native root certificates enabled (macOS Keychain, Windows/Linux store)
    // and layer any SSL_CERT_FILE / NODE_EXTRA_CA_CERTS PEM bundles on top.
    builder = builder.tls_built_in_root_certs(true);
    for cert in load_extra_root_certificates(extra_ca_paths) {
        builder = builder.add_root_certificate(cert);
    }
    builder
}

const PROTECTED_AI_PROVIDER_DOMAINS: &[&str] = &[
    "anthropic.com",
    "claude.ai",
    "claude.com",
    "claudeusercontent.com",
    "clau.de",
    "openai.com",
    "chatgpt.com",
    "oaistatic.com",
    "oaiusercontent.com",
    "googleapis.com",
    "aistudio.google.com",
    "antigravity.google.com",
    "x.ai",
    "grok.com",
    "github.com",
    "githubcopilot.com",
    "deepseek.com",
    "cursor.sh",
    "cursor.com",
    "cursor.ai",
];

fn matches_domain_or_subdomain(host: &str, domain: &str) -> bool {
    host == domain
        || host
            .strip_suffix(domain)
            .is_some_and(|prefix| prefix.ends_with('.'))
}

fn is_disallowed_no_proxy_rule(raw_rule: &str) -> bool {
    let trimmed = raw_rule.trim().to_ascii_lowercase();
    if trimmed.is_empty() {
        return false;
    }
    let without_scheme = trimmed
        .split_once("://")
        .map(|(_, rest)| rest)
        .unwrap_or(&trimmed);
    let authority = without_scheme
        .split(['/', '?', '#'])
        .next()
        .unwrap_or(without_scheme);
    let host = if let Some(rest) = authority.strip_prefix('[') {
        rest.split(']').next().unwrap_or(authority)
    } else if authority.matches(':').count() == 1 {
        authority.split(':').next().unwrap_or(authority)
    } else {
        authority
    }
    .trim_end_matches('.');
    if host.is_empty() || host == "*" || host == ".*" || host == "*.*" {
        return true;
    }
    let stripped = host.trim_start_matches("*.").trim_start_matches('.');
    if stripped.is_empty() {
        return true;
    }
    if (host.starts_with("*.") || host.starts_with('.'))
        && !stripped.contains('.')
        && !matches!(stripped, "local" | "localhost" | "internal" | "lan")
    {
        return true;
    }
    if PROTECTED_AI_PROVIDER_DOMAINS.iter().any(|domain| {
        matches_domain_or_subdomain(stripped, domain)
            || matches_domain_or_subdomain(domain, stripped)
    }) {
        return true;
    }
    if host.contains('*') {
        let needle_parts: Vec<&str> = host.split('*').filter(|part| !part.is_empty()).collect();
        if needle_parts.is_empty() {
            return true;
        }
        return PROTECTED_AI_PROVIDER_DOMAINS.iter().any(|domain| {
            let api_domain = format!("api.{domain}");
            [domain.to_string(), api_domain].iter().any(|candidate| {
                let mut remainder = candidate.as_str();
                for part in &needle_parts {
                    if let Some(idx) = remainder.find(part) {
                        remainder = &remainder[idx + part.len()..];
                    } else {
                        return false;
                    }
                }
                true
            })
        });
    }
    false
}

fn sanitize_proxy_bypass_for_reqwest(raw: &str) -> Option<String> {
    let mut kept: Vec<String> = Vec::new();
    for entry in raw.split([',', ';', '\n']) {
        let trimmed = entry.trim();
        if trimmed.is_empty() || is_disallowed_no_proxy_rule(trimmed) {
            continue;
        }
        if !kept.iter().any(|existing| existing == trimmed) {
            kept.push(trimmed.to_string());
        }
    }
    if kept.is_empty() {
        None
    } else {
        Some(kept.join(","))
    }
}

fn build_http_client_with_extra_ca_paths(
    proxy_url: Option<&str>,
    proxy_bypass: Option<&str>,
    extra_ca_paths: &[std::path::PathBuf],
) -> Result<reqwest::Client, String> {
    let mut builder = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(15));
    builder = apply_tls_root_certificates(builder, extra_ca_paths);
    if let Some(proxy_url) = proxy_url.map(str::trim).filter(|url| !url.is_empty()) {
        let mut proxy = reqwest::Proxy::all(proxy_url)
            .map_err(|_| "Invalid model bridge proxy configuration.".to_string())?;
        if let Some(bypass) = proxy_bypass
            .and_then(sanitize_proxy_bypass_for_reqwest)
            && let Some(no_proxy) = reqwest::NoProxy::from_string(&bypass)
        {
            proxy = proxy.no_proxy(Some(no_proxy));
        }
        builder = builder.proxy(proxy);
    }
    builder
        .build()
        .map_err(|error| format!("Failed to initialize model bridge HTTP client: {error}"))
}

fn build_http_client(
    proxy_url: Option<&str>,
    proxy_bypass: Option<&str>,
) -> Result<reqwest::Client, String> {
    let extra_ca_paths = extra_ca_cert_paths_from_env();
    build_http_client_with_extra_ca_paths(proxy_url, proxy_bypass, &extra_ca_paths)
}

fn build_local_http_client_with_extra_ca_paths(
    extra_ca_paths: &[std::path::PathBuf],
) -> Result<reqwest::Client, String> {
    let builder = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(15))
        .no_proxy();
    apply_tls_root_certificates(builder, extra_ca_paths)
        .build()
        .map_err(|error| format!("Failed to initialize local model bridge HTTP client: {error}"))
}

fn build_local_http_client() -> Result<reqwest::Client, String> {
    let extra_ca_paths = extra_ca_cert_paths_from_env();
    build_local_http_client_with_extra_ca_paths(&extra_ca_paths)
}

fn is_local_or_lan_ipv4(ip: std::net::Ipv4Addr) -> bool {
    ip.is_loopback() || ip.is_private() || ip.is_link_local() || ip.is_unspecified()
}

fn is_direct_local_or_lan_target(upstream_url: &str) -> bool {
    let Ok(url) = reqwest::Url::parse(upstream_url) else {
        return false;
    };
    let Some(host) = url.host_str() else {
        return false;
    };
    let unbracketed = host
        .strip_prefix('[')
        .and_then(|rest| rest.strip_suffix(']'))
        .unwrap_or(host);
    if let Ok(ip) = unbracketed.parse::<std::net::IpAddr>() {
        return match ip {
            std::net::IpAddr::V4(v4) => is_local_or_lan_ipv4(v4),
            std::net::IpAddr::V6(v6) => {
                v6.is_loopback()
                    || v6.is_unspecified()
                    || v6.is_unique_local()
                    || v6.is_unicast_link_local()
                    || v6.to_ipv4_mapped().is_some_and(is_local_or_lan_ipv4)
            }
        };
    }
    let trimmed = unbracketed.trim_end_matches('.').to_ascii_lowercase();
    trimmed == "localhost" || trimmed.ends_with(".localhost") || trimmed.ends_with(".local")
}

async fn read_response_error_body(
    response: &mut reqwest::Response,
) -> Result<String, ProtocolFailure> {
    if let Some(length) = response.content_length()
        && length > MAX_ERROR_BYTES as u64
    {
        return Err(ProtocolFailure {
            status: StatusCode::BAD_GATEWAY,
            message: format!("Response body exceeds {MAX_ERROR_BYTES} byte limit"),
        });
    }
    let mut output = Vec::new();
    loop {
        match response.chunk().await {
            Ok(Some(chunk)) => {
                if output.len() + chunk.len() > MAX_ERROR_BYTES {
                    return Err(ProtocolFailure {
                        status: StatusCode::BAD_GATEWAY,
                        message: format!("Response body exceeds {MAX_ERROR_BYTES} byte limit"),
                    });
                }
                output.extend_from_slice(&chunk);
            }
            Ok(None) => break,
            Err(error) => {
                return Err(ProtocolFailure {
                    status: StatusCode::BAD_GATEWAY,
                    message: format_error_chain(&error),
                });
            }
        }
    }
    Ok(String::from_utf8_lossy(&output).to_string())
}

fn stream_failure_message(error: &(dyn std::error::Error + 'static), route: &RouteConfig) -> String {
    redact(
        &format!("The model API stream failed: {}", format_error_chain(error)),
        route,
    )
}

fn native_response_stream(
    upstream: reqwest::Response,
    route: Arc<RouteConfig>,
    deadline: Instant,
) -> ResBody {
    let body_stream = stream::unfold(
        (upstream, 0usize, false),
        move |(mut upstream, mut bytes, done)| {
            let route = Arc::clone(&route);
            async move {
                if done {
                    return None;
                }
                let route_protocol = route.route_protocol.as_str();
                let next = tokio::time::timeout_at(deadline.into(), upstream.chunk()).await;
                match next {
                    Err(_) => {
                        let payload = error_frame(
                            route_protocol,
                            "The model API request timed out.",
                        );
                        Some((Ok(Frame::data(payload)), (upstream, bytes, true)))
                    }
                    Ok(Err(error)) => {
                        let message = stream_failure_message(&error, &route);
                        let payload = error_frame(route_protocol, &message);
                        Some((Ok(Frame::data(payload)), (upstream, bytes, true)))
                    }
                    Ok(Ok(None)) => None,
                    Ok(Ok(Some(chunk))) => {
                        bytes += chunk.len();
                        if bytes > MAX_NATIVE_RESPONSE_BYTES {
                            let payload = error_frame(
                                route_protocol,
                                "The model API response exceeded its size limit.",
                            );
                            return Some((Ok(Frame::data(payload)), (upstream, bytes, true)));
                        }
                        let frame = Frame::data(chunk);
                        Some((Ok(frame), (upstream, bytes, false)))
                    }
                }
            }
        },
    );
    stream_body(body_stream)
}

async fn relay_stream(upstream: reqwest::Response, deadline: Instant) -> ResBody {
    let body_stream = stream::unfold(
        (upstream, false),
        move |(mut upstream, done)| async move {
            if done {
                return None;
            }
            let next = tokio::time::timeout_at(deadline.into(), upstream.chunk()).await;
            match next {
                Err(_) | Ok(Ok(None)) => None,
                Ok(Ok(Some(chunk))) => Some((Ok(Frame::data(chunk)), (upstream, false))),
                Ok(Err(error)) => Some((
                    Err(io::Error::other(format_error_chain(&error))),
                    (upstream, true),
                )),
            }
        },
    );
    stream_body(body_stream)
}

struct BridgeStateHandle {
    state: Arc<BridgeState>,
}

async fn wait_for_route(
    state: &BridgeState,
    id: &str,
    timeout: Duration,
) -> Option<Arc<RouteConfig>> {
    let deadline = tokio::time::Instant::now() + timeout;
    loop {
        if let Some(route) = state
            .routes
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .get(id)
            .cloned()
        {
            return Some(route);
        }
        let notified = state.route_notify.notified();
        tokio::pin!(notified);
        notified.as_mut().enable();
        if let Some(route) = state
            .routes
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .get(id)
            .cloned()
        {
            return Some(route);
        }
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        if remaining.is_zero() {
            return None;
        }
        if tokio::time::timeout(remaining, notified).await.is_err() {
            return None;
        }
    }
}

impl BridgeStateHandle {
    async fn route_for(&self, id: &str) -> Option<Arc<RouteConfig>> {
        wait_for_route(&self.state, id, Duration::from_millis(500)).await
    }

    fn route_client(
        &self,
        route: &RouteConfig,
        upstream_url: &str,
    ) -> Result<reqwest::Client, String> {
        if let Some(proxy_url) = route
            .proxy_url
            .as_deref()
            .map(str::trim)
            .filter(|url| !url.is_empty())
        {
            let key = format!(
                "{}\0{}\0{}",
                route.id,
                proxy_url,
                route.proxy_bypass.as_deref().unwrap_or_default()
            );
            if let Some(client) = self
                .state
                .proxy_clients
                .lock()
                .unwrap_or_else(|error| error.into_inner())
                .get(&key)
                .cloned()
            {
                return Ok(client);
            }
            let client = build_http_client(Some(proxy_url), route.proxy_bypass.as_deref())?;
            let mut clients = self
                .state
                .proxy_clients
                .lock()
                .unwrap_or_else(|error| error.into_inner());
            if clients.len() >= MAX_BRIDGE_ROUTES {
                clients.clear();
            }
            clients.insert(key, client.clone());
            return Ok(client);
        }
        if is_direct_local_or_lan_target(upstream_url) {
            return Ok(self.state.local_client.clone());
        }
        Ok(self.state.client.clone())
    }

    async fn handle(self, request: Request<Incoming>) -> Response<ResBody> {
        let method = request.method().clone();
        let uri = request.uri().clone();
        let pathname = uri.path().to_string();
        let raw_query = uri.query().map(|q| format!("?{q}")).unwrap_or_default();
        let request_headers = request.headers().clone();

        let Some((route_id, route_path)) = split_bridge_path(&pathname)
            .map(|(id, path)| (id.to_string(), path.to_string()))
        else {
            return error_response("", StatusCode::UNAUTHORIZED, "Model route authentication failed.".to_string());
        };
        let Some(route) = self.route_for(&route_id).await else {
            return error_response("", StatusCode::UNAUTHORIZED, "Model route authentication failed.".to_string());
        };

        let authorization = auth_token(&request_headers);
        let host_ok = header_string(&request_headers, "host")
            .map(|host| host == self.state.expected_host)
            .unwrap_or(false);
        if request_has_origin(&request_headers)
            || !host_ok
            || !constant_time_eq(authorization.as_bytes(), route.token.as_bytes())
        {
            return error_response(
                &route.route_protocol,
                StatusCode::UNAUTHORIZED,
                "Model route authentication failed.".to_string(),
            );
        }

        if route.mode == "delegate" {
            return self
                .handle_delegate(request, &route, &pathname, &raw_query)
                .await;
        }
        self.handle_native(
            request,
            route,
            method,
            pathname,
            route_path,
            &raw_query,
            request_headers,
        )
        .await
    }

    async fn handle_delegate(
        self,
        request: Request<Incoming>,
        route: &Arc<RouteConfig>,
        pathname: &str,
        raw_query: &str,
    ) -> Response<ResBody> {
        let (parts, body) = request.into_parts();
        let method = parts.method;
        let headers = parts.headers;
        let Some(base) = route.delegate_base_url.as_deref() else {
            return error_response(
                &route.route_protocol,
                StatusCode::BAD_GATEWAY,
                "Model bridge delegate endpoint is missing.".to_string(),
            );
        };
        let Some(secret) = route.delegate_secret.as_deref() else {
            return error_response(
                &route.route_protocol,
                StatusCode::BAD_GATEWAY,
                "Model bridge delegate secret is missing.".to_string(),
            );
        };
        let body = match read_request_body(body).await {
            Ok(body) => body,
            Err(error) => {
                return error_response(&route.route_protocol, error.status, error.message);
            }
        };
        let url = format!("{}{}{}", base.trim_end_matches('/'), pathname, raw_query);
        let mut outbound = hyper::HeaderMap::new();
        let connection_tokens = connection_header_tokens(&headers);
        for (name, value) in headers.iter() {
            let lower = name.as_str().to_ascii_lowercase();
            if is_forbidden_upstream_header(&lower) || connection_tokens.contains(&lower) {
                continue;
            }
            outbound.insert(name.clone(), value.clone());
        }
        if let Ok(value) = HeaderValue::from_str(secret) {
            outbound.insert(HeaderName::from_static("x-tavro-bridge-internal"), value);
        }
        let deadline = Instant::now() + Duration::from_millis(MODEL_REQUEST_TIMEOUT_MS);
        let request_builder = self
            .state
            .local_client
            .request(method, &url)
            .headers(outbound)
            .body(body);
        let upstream = tokio::time::timeout_at(deadline.into(), request_builder.send()).await;
        let upstream = match upstream {
            Err(_) => {
                return error_response(
                    &route.route_protocol,
                    StatusCode::GATEWAY_TIMEOUT,
                    "The model conversion service timed out.".to_string(),
                );
            }
            Ok(Err(error)) => {
                return error_response(
                    &route.route_protocol,
                    StatusCode::BAD_GATEWAY,
                    redact(
                        &format!(
                            "Model conversion service failed: {}",
                            format_error_chain(&error)
                        ),
                        route,
                    ),
                );
            }
            Ok(Ok(response)) => response,
        };
        let status = upstream.status();
        let content_type = upstream
            .headers()
            .get("content-type")
            .and_then(|value| value.to_str().ok())
            .unwrap_or("application/json")
            .to_string();
        let cache_control = upstream
            .headers()
            .get("cache-control")
            .and_then(|value| value.to_str().ok())
            .map(ToString::to_string);
        let stream = relay_stream(upstream, deadline).await;
        let mut builder = Response::builder().status(status);
        builder = builder.header("content-type", content_type);
        if let Some(cache_control) = cache_control {
            builder = builder.header("cache-control", cache_control);
        }
        builder
            .body(stream)
            .unwrap_or_else(|_| error_response(&route.route_protocol, StatusCode::BAD_GATEWAY, "Invalid response.".to_string()))
    }

    #[allow(clippy::too_many_arguments)]
    async fn handle_native(
        self,
        request: Request<Incoming>,
        route: Arc<RouteConfig>,
        method: Method,
        pathname: String,
        route_path: String,
        raw_query: &str,
        request_headers: hyper::HeaderMap,
    ) -> Response<ResBody> {
        let (_parts, body) = request.into_parts();
        if route.route_protocol == "gemini" {
            return self
                .handle_gemini(route, method, route_path, raw_query, request_headers, body)
                .await;
        }
        let result = self
            .handle_native_protocol(
                route.clone(),
                method,
                pathname,
                route_path,
                request_headers,
                body,
            )
            .await;
        match result {
            Ok(response) => response,
            Err(error) => error_response(
                &route.route_protocol,
                error.status,
                redact(&error.message, &route),
            ),
        }
    }

    async fn handle_gemini(
        self,
        route: Arc<RouteConfig>,
        method: Method,
        route_path: String,
        raw_query: &str,
        request_headers: hyper::HeaderMap,
        body: Incoming,
    ) -> Response<ResBody> {
        let failure = |status: StatusCode, message: String| {
            error_response(&route.route_protocol, status, redact(&message, &route))
        };
        if route.protocol != "gemini" {
            return failure(
                StatusCode::BAD_REQUEST,
                "Antigravity bridge only forwards native Gemini API providers.".to_string(),
            );
        }
        if !(method == Method::POST || method == Method::GET)
            || !gemini_route_supported(&route_path)
        {
            return failure(
                StatusCode::NOT_FOUND,
                "This model API operation is not supported by the selected protocol.".to_string(),
            );
        }
        let raw_body = if method == Method::POST {
            match read_request_body(body).await {
                Ok(bytes) => Some(bytes),
                Err(error) => return failure(error.status, error.message),
            }
        } else {
            None
        };
        let upstream_url = match gemini_native_endpoint(&route, &route_path) {
            Ok(url) => format!("{url}{raw_query}"),
            Err(message) => return failure(StatusCode::BAD_REQUEST, message),
        };
        let mut headers = hyper::HeaderMap::new();
        let connection_tokens = connection_header_tokens(&request_headers);
        insert_allowed_custom_headers(&mut headers, &route.custom_headers, &connection_tokens);
        if let Ok(value) = HeaderValue::from_str(route.key.as_deref().unwrap_or_default()) {
            headers.insert(HeaderName::from_static("x-goog-api-key"), value);
        }
        if let Some(content_type) = header_string(&request_headers, "content-type") {
            if let Ok(value) = HeaderValue::from_str(&content_type) {
                headers.insert(hyper::header::CONTENT_TYPE, value);
            }
        } else if method == Method::POST {
            headers.insert(
                hyper::header::CONTENT_TYPE,
                HeaderValue::from_static("application/json"),
            );
        }
        if let Some(accept) = header_string(&request_headers, "accept")
            && let Ok(value) = HeaderValue::from_str(&accept)
        {
            headers.insert(hyper::header::ACCEPT, value);
        }
        let client = match self.route_client(&route, &upstream_url) {
            Ok(client) => client,
            Err(message) => return failure(StatusCode::BAD_GATEWAY, message),
        };
        let deadline = Instant::now() + Duration::from_millis(MODEL_REQUEST_TIMEOUT_MS);
        let request_builder = client.request(method, &upstream_url).headers(headers);
        let request_builder = match raw_body {
            Some(body) => request_builder.body(body),
            None => request_builder,
        };
        let upstream = match tokio::time::timeout_at(deadline.into(), request_builder.send()).await
        {
            Err(_) => {
                return failure(
                    StatusCode::GATEWAY_TIMEOUT,
                    "The model API request timed out.".to_string(),
                );
            }
            Ok(Err(error)) => {
                return failure(StatusCode::BAD_GATEWAY, format_error_chain(&error));
            }
            Ok(Ok(response)) => response,
        };
        let status = upstream.status();
        if status.is_redirection() {
            return failure(
                StatusCode::BAD_GATEWAY,
                "Model API redirects are not allowed.".to_string(),
            );
        }
        if !status.is_success() {
            let mut upstream = upstream;
            let detail = match read_response_error_body(&mut upstream).await {
                Ok(detail) => detail,
                Err(error) => return failure(error.status, error.message),
            };
            let body_text = redact(&detail, &route);
            return Response::builder()
                .status(status)
                .header(
                    "content-type",
                    upstream
                        .headers()
                        .get("content-type")
                        .and_then(|value| value.to_str().ok())
                        .unwrap_or("application/json"),
                )
                .header("cache-control", "no-store")
                .body(full_body(body_text))
                .unwrap_or_else(|_| {
                    failure(StatusCode::BAD_GATEWAY, "Invalid response.".to_string())
                });
        }
        let content_type = upstream
            .headers()
            .get("content-type")
            .and_then(|value| value.to_str().ok())
            .unwrap_or("application/json")
            .to_string();
        let stream = native_response_stream(upstream, route.clone(), deadline);
        Response::builder()
            .status(status)
            .header("content-type", content_type)
            .header("cache-control", "no-store")
            .body(stream)
            .unwrap_or_else(|_| {
                failure(StatusCode::BAD_GATEWAY, "Invalid response.".to_string())
            })
    }

    async fn handle_native_protocol(
        self,
        route: Arc<RouteConfig>,
        method: Method,
        pathname: String,
        route_path: String,
        request_headers: hyper::HeaderMap,
        body: Incoming,
    ) -> Result<Response<ResBody>, ProtocolFailure> {
        let unmatched = || ProtocolFailure {
            status: StatusCode::NOT_FOUND,
            message: "This model API operation is not supported by the selected protocol."
                .to_string(),
        };
        let Some(operation_path) = route_path.strip_prefix("/v1/") else {
            return Err(unmatched());
        };
        if operation_path.contains('?') {
            return Err(unmatched());
        }
        let operation = if route.route_protocol == "anthropic" {
            "messages"
        } else {
            "responses"
        };
        let native = route.route_protocol == route.protocol;
        let auxiliary_suffix = if operation == "messages" {
            "count_tokens"
        } else {
            "compact"
        };
        let native_auxiliary = native
            && operation_path == format!("{operation}/{auxiliary_suffix}");
        if method != Method::POST || (operation_path != operation && !native_auxiliary) {
            return Err(unmatched());
        }
        let raw_body = read_request_body(body).await?;
        let (_parsed, model) = parse_body_model(&raw_body)?;
        let turn_key = if route.route_protocol == "responses" {
            codex_turn_key(&request_headers, &pathname, &model)
        } else {
            None
        };
        if let Some(key) = turn_key.as_deref()
            && self
                .state
                .denied_turns
                .lock()
                .unwrap_or_else(|error| error.into_inner())
                .contains(key)
        {
            return Err(ProtocolFailure {
                status: StatusCode::FORBIDDEN,
                message: CODEX_OFFICIAL_CLIENTS_ONLY.to_string(),
            });
        }
        let content_type = if native {
            header_string(&request_headers, "content-type")
        } else {
            None
        };
        let accept = if native {
            header_string(&request_headers, "accept")
        } else {
            None
        };
        let headers = build_bridge_upstream_headers(
            &route,
            native,
            &request_headers,
            content_type.as_deref(),
            accept.as_deref(),
        );
        let endpoint = bridge_api_endpoint(&route, &model)
            .map_err(|message| ProtocolFailure {
                status: StatusCode::BAD_REQUEST,
                message,
            })?;
        let suffix = if native_auxiliary {
            format!("/{}", if operation == "messages" { "count_tokens" } else { "compact" })
        } else {
            String::new()
        };
        let upstream_url = format!("{endpoint}{suffix}");
        let client = self
            .route_client(&route, &upstream_url)
            .map_err(|message| ProtocolFailure {
                status: StatusCode::BAD_GATEWAY,
                message,
            })?;
        let deadline = Instant::now() + Duration::from_millis(MODEL_REQUEST_TIMEOUT_MS);
        let request_builder = client.post(&upstream_url).headers(headers).body(raw_body);
        let upstream = match tokio::time::timeout_at(deadline.into(), request_builder.send()).await
        {
            Err(_) => {
                return Err(ProtocolFailure {
                    status: StatusCode::GATEWAY_TIMEOUT,
                    message: "The model API request timed out.".to_string(),
                });
            }
            Ok(Err(error)) => {
                return Err(ProtocolFailure {
                    status: StatusCode::BAD_GATEWAY,
                    message: format_error_chain(&error),
                });
            }
            Ok(Ok(response)) => response,
        };
        let status = upstream.status();
        if status.is_redirection() {
            return Err(ProtocolFailure {
                status: StatusCode::BAD_GATEWAY,
                message: "Model API redirects are not allowed.".to_string(),
            });
        }
        if !status.is_success() {
            let mut upstream = upstream;
            let detail = read_response_error_body(&mut upstream).await?;
            if route.route_protocol == "responses"
                && status == StatusCode::FORBIDDEN
                && detail.contains(CODEX_OFFICIAL_CLIENTS_ONLY)
            {
                if let Some(key) = turn_key {
                    self.state
                        .denied_turns
                        .lock()
                        .unwrap_or_else(|error| error.into_inner())
                        .insert(key);
                }
                return Err(ProtocolFailure {
                    status,
                    message: CODEX_OFFICIAL_CLIENTS_ONLY.to_string(),
                });
            }
            return Err(ProtocolFailure {
                status,
                message: format!("Model API returned HTTP {}: {detail}", status.as_u16()),
            });
        }
        let content_type = upstream
            .headers()
            .get("content-type")
            .and_then(|value| value.to_str().ok())
            .unwrap_or("application/json")
            .to_string();
        let stream = native_response_stream(upstream, route.clone(), deadline);
        Response::builder()
            .status(status)
            .header("content-type", content_type)
            .header("cache-control", "no-store")
            .body(stream)
            .map_err(|_| ProtocolFailure {
                status: StatusCode::BAD_GATEWAY,
                message: "Invalid response.".to_string(),
            })
    }
}

fn split_bridge_path(pathname: &str) -> Option<(&str, &str)> {
    let rest = pathname.strip_prefix("/bridge/")?;
    if rest.len() < 66 {
        return None;
    }
    let (id, suffix) = rest.split_at(64);
    if !is_lower_hex_64(id) || !suffix.starts_with('/') {
        return None;
    }
    Some((id, suffix))
}

fn auth_token(headers: &hyper::HeaderMap) -> String {
    if let Some(value) = header_string(headers, "authorization") {
        return value.strip_prefix("Bearer ").unwrap_or(&value).to_string();
    }
    if let Some(value) = header_string(headers, "x-api-key") {
        return value;
    }
    if let Some(value) = header_string(headers, "x-goog-api-key") {
        return value;
    }
    String::new()
}

fn gemini_route_supported(route_path: &str) -> bool {
    let stripped = if let Some(rest) = route_path.strip_prefix("/v1beta/") {
        rest
    } else if let Some(rest) = route_path.strip_prefix("/v1alpha/") {
        rest
    } else if let Some(rest) = route_path.strip_prefix("/v1/") {
        rest
    } else if let Some(rest) = route_path.strip_prefix('/') {
        rest
    } else {
        return false;
    };
    stripped == "models" || stripped.starts_with("models/")
}

fn register_route(state: &Arc<BridgeState>, route: RouteConfig) {
    let mut routes = state
        .routes
        .lock()
        .unwrap_or_else(|error| error.into_inner());
    if !routes.contains_key(&route.id) && routes.len() >= MAX_BRIDGE_ROUTES {
        return;
    }
    routes.insert(route.id.clone(), Arc::new(route));
    drop(routes);
    state.route_notify.notify_waiters();
}

async fn serve_connection(
    stream: TcpStream,
    state: Arc<BridgeState>,
    shutdown: watch::Receiver<bool>,
) {
    let service = service_fn(move |request: Request<Incoming>| {
        let handle = BridgeStateHandle {
            state: state.clone(),
        };
        async move { Ok::<_, Infallible>(handle.handle(request).await) }
    });
    let mut builder = http1::Builder::new();
    builder
        .keep_alive(true)
        .header_read_timeout(Some(Duration::from_secs(15)))
        .timer(TokioTimer::new());
    let connection = builder.serve_connection(TokioIo::new(stream), service);
    tokio::pin!(connection);
    let mut shutdown = shutdown;
    tokio::select! {
        result = &mut connection => {
            if let Err(_error) = result {
                // Connection errors end only this client stream.
            }
        }
        _ = shutdown.changed() => {}
    }
}

async fn serve_accept_loop(
    listener: TcpListener,
    state: Arc<BridgeState>,
    mut shutdown: watch::Receiver<bool>,
) {
    let permits = Arc::new(Semaphore::new(MAX_CONNECTIONS));
    let mut connections = JoinSet::new();
    loop {
        tokio::select! {
            _ = shutdown.changed() => {
                if *shutdown.borrow() {
                    break;
                }
            }
            joined = connections.join_next(), if !connections.is_empty() => {
                drop(joined);
            }
            accepted = listener.accept() => {
                match accepted {
                    Ok((stream, _peer)) => {
                        let Ok(permit) = permits.clone().try_acquire_owned() else {
                            drop(stream);
                            continue;
                        };
                        let state = state.clone();
                        let shutdown_rx = shutdown.clone();
                        connections.spawn(async move {
                            let _permit = permit;
                            serve_connection(stream, state, shutdown_rx).await;
                        });
                    }
                    Err(_) => {
                        tokio::time::sleep(Duration::from_millis(10)).await;
                    }
                }
            }
        }
    }
    connections.abort_all();
    while connections.join_next().await.is_some() {}
}

fn emit_ready(port: u16) -> io::Result<()> {
    let mut stdout = io::stdout().lock();
    writeln!(stdout, "{}", json!({"type": "ready", "port": port}))?;
    stdout.flush()
}

/// Loopback HTTP/SSE protocol bridge data plane launched by the desktop host.
pub fn serve_ccswitch_bridge() -> io::Result<()> {
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()?;
    let result = runtime.block_on(run_bridge());
    runtime.shutdown_timeout(Duration::from_secs(1));
    result
}

async fn run_bridge() -> io::Result<()> {
    let listener = TcpListener::bind(("127.0.0.1", 0)).await?;
    let port = listener.local_addr()?.port();
    let expected_host = format!("127.0.0.1:{port}");
    let client = build_http_client(None, None).map_err(io::Error::other)?;
    let local_client = build_local_http_client().map_err(io::Error::other)?;
    let state = Arc::new(BridgeState {
        routes: Mutex::new(HashMap::new()),
        route_notify: Notify::new(),
        denied_turns: Mutex::new(BoundedTurns::new()),
        client,
        local_client,
        proxy_clients: Mutex::new(HashMap::new()),
        expected_host,
    });
    let (shutdown_tx, shutdown_rx) = watch::channel(false);
    emit_ready(port)?;

    let stdin_state = state.clone();
    let stdin_shutdown = shutdown_tx.clone();
    tokio::spawn(async move {
        let reader = BufReader::new(tokio::io::stdin());
        let mut lines = reader.lines();
        loop {
            match lines.next_line().await {
                Ok(Some(line)) => {
                    let trimmed = line.trim();
                    if trimmed.is_empty() {
                        continue;
                    }
                    match serde_json::from_str::<ControlCommand>(trimmed) {
                        Ok(ControlCommand::Register { route }) => {
                            register_route(&stdin_state, *route);
                        }
                        Ok(ControlCommand::Close) => {
                            let _ = stdin_shutdown.send(true);
                            break;
                        }
                        Err(_) => {
                            let _ = writeln!(
                                std::io::stderr(),
                                "tavro-rust models-ccswitch-bridge rejected a control frame"
                            );
                        }
                    }
                }
                Ok(None) | Err(_) => {
                    let _ = stdin_shutdown.send(true);
                    break;
                }
            }
        }
    });

    #[cfg(unix)]
    {
        let parent_shutdown = shutdown_tx.clone();
        let initial_parent = unsafe { libc::getppid() };
        tokio::spawn(async move {
            let mut interval = tokio::time::interval(Duration::from_millis(500));
            loop {
                interval.tick().await;
                let current_parent = unsafe { libc::getppid() };
                if current_parent != initial_parent || current_parent <= 1 {
                    let _ = parent_shutdown.send(true);
                    break;
                }
                if *parent_shutdown.borrow() {
                    break;
                }
            }
        });
    }

    serve_accept_loop(listener, state, shutdown_rx).await;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_route() -> RouteConfig {
        RouteConfig {
            id: "a".repeat(64),
            token: "b".repeat(64),
            mode: "native".to_string(),
            protocol: "responses".to_string(),
            route_protocol: "responses".to_string(),
            base_url: Some("https://example.invalid/v1".to_string()),
            key: Some("secret-key".to_string()),
            bearer: true,
            custom_headers: BTreeMap::new(),
            delegate_base_url: None,
            delegate_secret: None,
            proxy_url: None,
            proxy_bypass: None,
        }
    }

    #[test]
    fn bridge_path_requires_64_hex_route_and_suffix() {
        let id = "a".repeat(64);
        let path = format!("/bridge/{id}/v1/responses");
        let (parsed_id, suffix) = split_bridge_path(&path).expect("valid bridge path");
        assert_eq!(parsed_id, id);
        assert_eq!(suffix, "/v1/responses");
        assert!(split_bridge_path(&format!("/bridge/{id}")).is_none());
        assert!(split_bridge_path("/bridge/nothex/v1/responses").is_none());
    }

    #[test]
    fn turn_key_is_stable_for_same_turn_and_differs_for_new_turn() {
        let mut headers = hyper::HeaderMap::new();
        headers.insert(
            HeaderName::from_static("x-codex-turn-metadata"),
            HeaderValue::from_str(r#"{"thread_id":"t","turn_id":"u"}"#).unwrap(),
        );
        let first = codex_turn_key(&headers, "/bridge/x/v1/responses", "model").unwrap();
        let again = codex_turn_key(&headers, "/bridge/x/v1/responses", "model").unwrap();
        assert_eq!(first, again);
        headers.insert(
            HeaderName::from_static("x-codex-turn-metadata"),
            HeaderValue::from_str(r#"{"thread_id":"t","turn_id":"u2"}"#).unwrap(),
        );
        let next = codex_turn_key(&headers, "/bridge/x/v1/responses", "model").unwrap();
        assert_ne!(first, next);
    }

    #[test]
    fn bounded_turns_evicts_oldest_past_capacity() {
        let mut turns = BoundedTurns::new();
        for index in 0..MAX_DENIED_TURNS {
            turns.insert(format!("turn-{index}"));
        }
        turns.insert("turn-new".to_string());
        assert!(!turns.contains("turn-0"));
        assert!(turns.contains("turn-1"));
        assert!(turns.contains("turn-new"));
    }

    #[test]
    fn redaction_removes_provider_key_and_route_token() {
        let route = test_route();
        let text = format!("key=secret-key token={}", route.token);
        let redacted = redact(&text, &route);
        assert!(!redacted.contains("secret-key"));
        assert!(!redacted.contains(&route.token));
        assert!(redacted.contains("[redacted]"));
    }

    #[test]
    fn native_headers_preserve_codex_official_headers_and_drop_cookie() {
        let route = test_route();
        let mut incoming = hyper::HeaderMap::new();
        incoming.insert("session-id", HeaderValue::from_static("session-1"));
        incoming.insert("thread-id", HeaderValue::from_static("thread-1"));
        incoming.insert("x-codex-window-id", HeaderValue::from_static("window:0"));
        incoming.insert("x-openai-internal", HeaderValue::from_static("true"));
        incoming.insert("cookie", HeaderValue::from_static("secret=1"));
        incoming.insert("host", HeaderValue::from_static("evil.example"));
        let headers = build_bridge_upstream_headers(
            &route,
            true,
            &incoming,
            Some("application/json"),
            Some("text/event-stream"),
        );
        assert_eq!(
            headers.get("session-id").and_then(|v| v.to_str().ok()),
            Some("session-1")
        );
        assert_eq!(
            headers.get("thread-id").and_then(|v| v.to_str().ok()),
            Some("thread-1")
        );
        assert_eq!(
            headers.get("x-codex-window-id").and_then(|v| v.to_str().ok()),
            Some("window:0")
        );
        assert_eq!(
            headers.get("x-openai-internal").and_then(|v| v.to_str().ok()),
            Some("true")
        );
        assert_eq!(
            headers.get("authorization").and_then(|v| v.to_str().ok()),
            Some("Bearer secret-key")
        );
        assert!(headers.get("cookie").is_none());
        assert!(headers.get("host").is_none());
    }
    fn test_route_with_id(id: &str) -> RouteConfig {
        let mut route = test_route();
        route.id = id.to_string();
        route
    }

    fn test_state() -> BridgeState {
        BridgeState {
            routes: Mutex::new(HashMap::new()),
            route_notify: Notify::new(),
            denied_turns: Mutex::new(BoundedTurns::new()),
            client: build_http_client(None, None).expect("default client"),
            local_client: build_local_http_client().expect("local client"),
            proxy_clients: Mutex::new(HashMap::new()),
            expected_host: "127.0.0.1:8080".to_string(),
        }
    }

    #[test]
    fn origin_header_rejects_non_utf8_non_empty_values() {
        let mut headers = hyper::HeaderMap::new();
        assert!(!request_has_origin(&headers));
        headers.insert("origin", HeaderValue::from_static(""));
        assert!(!request_has_origin(&headers));
        headers.insert(
            "origin",
            HeaderValue::from_bytes(&[0xff]).expect("non-utf8 origin header"),
        );
        assert!(request_has_origin(&headers));
    }

    #[tokio::test]
    async fn request_body_errors_only_limit_errors_map_to_payload_too_large() {
        let error = Limited::new(Full::new(Bytes::from_static(b"123456")), 3)
            .collect()
            .await
            .expect_err("length limit error");
        let failure = request_body_failure(&*error);
        assert_eq!(failure.status, StatusCode::PAYLOAD_TOO_LARGE);
        assert_eq!(failure.message, "Model request is too large.");
        let other = io::Error::other("stream broken");
        let failure = request_body_failure(&other);
        assert_eq!(failure.status, StatusCode::BAD_REQUEST);
        assert_eq!(failure.message, "Invalid model request body.");
    }

    #[test]
    fn redaction_removes_delegate_secret_and_proxy_credentials() {
        let mut route = test_route();
        route.delegate_secret = Some("delegate-secret-value".to_string());
        route.proxy_url = Some("http://proxy-user:proxy-pass@127.0.0.1:7890".to_string());
        let text =
            "delegate-secret-value http://proxy-user:proxy-pass@127.0.0.1:7890 proxy-pass";
        let redacted = redact(text, &route);
        assert!(!redacted.contains("delegate-secret-value"));
        assert!(!redacted.contains("proxy-pass"));
        assert!(!redacted.contains("http://proxy-user"));
    }

    #[tokio::test]
    async fn route_wait_keeps_waiting_after_unrelated_route_registration() {
        let state = Arc::new(test_state());
        let waiter_state = state.clone();
        let target_id = "b".repeat(64);
        let waiter = tokio::spawn(async move {
            wait_for_route(&waiter_state, &target_id, Duration::from_millis(500)).await
        });
        tokio::time::sleep(Duration::from_millis(20)).await;
        register_route(&state, test_route_with_id(&"a".repeat(64)));
        tokio::time::sleep(Duration::from_millis(20)).await;
        register_route(&state, test_route_with_id(&"b".repeat(64)));
        let found = waiter.await.expect("waiter task");
        assert_eq!(
            found.expect("route registered after unrelated wake").id,
            "b".repeat(64)
        );
    }

    #[tokio::test]
    async fn explicit_proxy_routes_requests_and_honors_bypass() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};

        let proxy_listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let proxy_addr = proxy_listener.local_addr().unwrap();
        let proxy_task = tokio::spawn(async move {
            let (mut stream, _) = proxy_listener.accept().await.unwrap();
            let mut buffer = vec![0u8; 4096];
            let read = stream.read(&mut buffer).await.unwrap();
            let request = String::from_utf8_lossy(&buffer[..read]).to_string();
            stream
                .write_all(
                    b"HTTP/1.1 200 OK\r\ncontent-length: 7\r\nconnection: close\r\n\r\nproxied",
                )
                .await
                .unwrap();
            request
        });
        let client = build_http_client(
            Some(&format!("http://{proxy_addr}")),
            Some("localhost,127.0.0.1,::1"),
        )
        .unwrap();
        let response = client
            .get("http://model-target.invalid/v1/responses")
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(response.text().await.unwrap(), "proxied");
        let request = proxy_task.await.unwrap();
        assert!(
            request.starts_with("GET http://model-target.invalid/v1/responses HTTP/1.1"),
            "unexpected proxy request: {request}"
        );

        let target_listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let target_addr = target_listener.local_addr().unwrap();
        let target_task = tokio::spawn(async move {
            let (mut stream, _) = target_listener.accept().await.unwrap();
            let mut buffer = vec![0u8; 2048];
            let _ = stream.read(&mut buffer).await.unwrap();
            stream
                .write_all(
                    b"HTTP/1.1 200 OK\r\ncontent-length: 6\r\nconnection: close\r\n\r\ndirect",
                )
                .await
                .unwrap();
        });
        let bypass_client = build_http_client(
            Some("http://127.0.0.1:1"),
            Some("localhost,127.0.0.1,::1"),
        )
        .unwrap();
        let response = bypass_client
            .get(format!("http://{target_addr}/direct"))
            .send()
            .await
            .unwrap();
        assert_eq!(response.text().await.unwrap(), "direct");
        target_task.await.unwrap();
    }

    #[test]
    fn native_headers_forward_codex_accept_encoding_and_strip_hop_by_hop_headers() {
        let mut route = test_route();
        route.custom_headers.insert(
            "connection".to_string(),
            "keep-alive, x-provider-hop".to_string(),
        );
        route
            .custom_headers
            .insert("host".to_string(), "evil.example".to_string());
        route
            .custom_headers
            .insert("content-length".to_string(), "1".to_string());
        route
            .custom_headers
            .insert("x-provider-tag".to_string(), "kept".to_string());
        let mut incoming = hyper::HeaderMap::new();
        incoming.insert(
            "user-agent",
            HeaderValue::from_static("codex_cli_rs/0.177.4 (Mac OS; arm64)"),
        );
        incoming.insert("originator", HeaderValue::from_static("codex_cli_rs"));
        incoming.insert("session-id", HeaderValue::from_static("session-1"));
        incoming.insert("accept-encoding", HeaderValue::from_static("zstd,gzip"));
        incoming.insert(
            "x-codex-turn-metadata",
            HeaderValue::from_static(r#"{"thread_id":"t","turn_id":"u"}"#),
        );
        incoming.insert("connection", HeaderValue::from_static("keep-alive"));
        incoming.insert("keep-alive", HeaderValue::from_static("timeout=5"));
        incoming.insert("proxy-connection", HeaderValue::from_static("keep-alive"));
        incoming.insert("proxy-authorization", HeaderValue::from_static("Basic c2VjcmV0"));
        incoming.insert("te", HeaderValue::from_static("trailers"));
        incoming.insert("upgrade", HeaderValue::from_static("websocket"));
        incoming.insert("content-length", HeaderValue::from_static("123"));
        incoming.insert("host", HeaderValue::from_static("evil.example"));
        incoming.insert("cookie", HeaderValue::from_static("secret=1"));
        let headers = build_bridge_upstream_headers(
            &route,
            true,
            &incoming,
            Some("application/json"),
            Some("text/event-stream"),
        );
        assert_eq!(
            headers.get("accept-encoding").and_then(|v| v.to_str().ok()),
            Some("zstd,gzip")
        );
        assert_eq!(
            headers.get("user-agent").and_then(|v| v.to_str().ok()),
            Some("codex_cli_rs/0.177.4 (Mac OS; arm64)")
        );
        assert_eq!(
            headers.get("originator").and_then(|v| v.to_str().ok()),
            Some("codex_cli_rs")
        );
        assert_eq!(
            headers.get("x-codex-turn-metadata").and_then(|v| v.to_str().ok()),
            Some(r#"{"thread_id":"t","turn_id":"u"}"#)
        );
        assert_eq!(
            headers.get("x-provider-tag").and_then(|v| v.to_str().ok()),
            Some("kept")
        );
        assert_eq!(
            headers.get("authorization").and_then(|v| v.to_str().ok()),
            Some("Bearer secret-key")
        );
        for forbidden in [
            "host",
            "content-length",
            "connection",
            "keep-alive",
            "proxy-connection",
            "proxy-authorization",
            "te",
            "upgrade",
            "cookie",
        ] {
            assert!(headers.get(forbidden).is_none(), "unexpected header {forbidden}");
        }
    }

    #[test]
    fn accept_encoding_only_forwards_supported_codecs() {
        assert_eq!(
            sanitize_accept_encoding("zstd,gzip").and_then(|v| v.to_str().ok().map(str::to_string)),
            Some("zstd,gzip".to_string())
        );
        assert_eq!(
            sanitize_accept_encoding("gzip;q=1.0, br").and_then(|v| {
                v.to_str().ok().map(str::to_string)
            }),
            Some("gzip;q=1.0, br".to_string())
        );
        assert!(sanitize_accept_encoding("compress").is_none());
        assert!(sanitize_accept_encoding("gzip, ").is_none());
        let mut route = test_route();
        route.route_protocol = "responses".to_string();
        let mut incoming = hyper::HeaderMap::new();
        incoming.insert("accept-encoding", HeaderValue::from_static("compress"));
        let headers = build_bridge_upstream_headers(&route, true, &incoming, None, None);
        assert!(headers.get("accept-encoding").is_none());
    }

    #[test]
    fn redaction_removes_url_credentials_from_error_text() {
        let mut route = test_route();
        route.proxy_url = Some("http://proxy-user:proxy-pass@127.0.0.1:7890".to_string());
        let text = "request to https://api-user:api-pass@model.invalid/v1 failed via http://proxy-user:proxy-pass@127.0.0.1:7890";
        let redacted = redact(text, &route);
        assert!(!redacted.contains("api-user"));
        assert!(!redacted.contains("api-pass"));
        assert!(!redacted.contains("proxy-user"));
        assert!(!redacted.contains("proxy-pass"));
        assert!(redacted.contains("https://[redacted]@model.invalid/v1"));
        assert!(redacted.contains("[redacted]"));
    }

    #[tokio::test]
    async fn transport_error_chain_includes_source_and_redacts_credentials() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let addr = listener.local_addr().unwrap();
        drop(listener);
        let client = reqwest::Client::builder()
            .no_proxy()
            .connect_timeout(Duration::from_secs(2))
            .build()
            .unwrap();
        let error = client
            .post(format!("http://route-user:route-pass@{addr}/v1/responses"))
            .body("{}")
            .send()
            .await
            .expect_err("connection to closed port must fail");
        let route = test_route();
        let raw = format_error_chain(&error);
        assert!(raw.len() > error.to_string().len());
        let message = redact(&raw, &route);
        assert!(message.contains("error sending request for url"));
        assert!(!message.contains("route-user"));
        assert!(!message.contains("route-pass"));
        let lower = message.to_ascii_lowercase();
        assert!(
            lower.contains("connect") || lower.contains("refused"),
            "missing transport cause in: {message}"
        );
    }

    #[test]
    fn connection_declared_headers_drop_custom_and_responses_passthrough_headers() {
        let mut route = test_route();
        route.route_protocol = "responses".to_string();
        route
            .custom_headers
            .insert("x-provider-tag".to_string(), "drop".to_string());
        route
            .custom_headers
            .insert("x-provider-kept".to_string(), "kept".to_string());
        let mut incoming = hyper::HeaderMap::new();
        incoming.insert(
            "connection",
            HeaderValue::from_static("keep-alive, x-provider-tag, x-codex-window-id"),
        );
        incoming.insert("x-codex-window-id", HeaderValue::from_static("window:0"));
        incoming.insert(
            "x-codex-beta-features",
            HeaderValue::from_static("remote_compaction_v2"),
        );
        let headers = build_bridge_upstream_headers(&route, true, &incoming, None, None);
        assert_eq!(
            headers
                .get("x-provider-kept")
                .and_then(|v| v.to_str().ok()),
            Some("kept")
        );
        assert_eq!(
            headers
                .get("x-codex-beta-features")
                .and_then(|v| v.to_str().ok()),
            Some("remote_compaction_v2")
        );
        assert!(headers.get("x-provider-tag").is_none());
        assert!(headers.get("x-codex-window-id").is_none());
    }

    #[test]
    fn gemini_custom_headers_filter_hop_by_hop_and_connection_tokens() {
        let mut custom_headers = BTreeMap::new();
        custom_headers.insert("connection".to_string(), "close".to_string());
        custom_headers.insert("proxy-connection".to_string(), "keep-alive".to_string());
        custom_headers.insert("host".to_string(), "evil.example".to_string());
        custom_headers.insert("content-length".to_string(), "1".to_string());
        custom_headers.insert("originator".to_string(), "gemini_cli_test".to_string());
        custom_headers.insert("x-declared-hop".to_string(), "drop".to_string());
        let mut connection_tokens = HashSet::new();
        connection_tokens.insert("x-declared-hop".to_string());
        let mut headers = hyper::HeaderMap::new();
        insert_allowed_custom_headers(&mut headers, &custom_headers, &connection_tokens);
        assert_eq!(
            headers.get("originator").and_then(|v| v.to_str().ok()),
            Some("gemini_cli_test")
        );
        for forbidden in [
            "connection",
            "proxy-connection",
            "host",
            "content-length",
            "x-declared-hop",
        ] {
            assert!(headers.get(forbidden).is_none(), "unexpected header {forbidden}");
        }
    }

    #[derive(Debug)]
    struct LeakyError {
        message: String,
        cause: Option<Box<LeakyError>>,
    }

    impl std::fmt::Display for LeakyError {
        fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            formatter.write_str(&self.message)
        }
    }

    impl std::error::Error for LeakyError {
        fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
            self.cause
                .as_ref()
                .map(|cause| cause.as_ref() as &(dyn std::error::Error + 'static))
        }
    }

    #[test]
    fn stream_failure_message_includes_chain_and_redacts_all_route_secrets() {
        let mut route = test_route();
        route.delegate_secret = Some("delegate-secret-value".to_string());
        route.proxy_url = Some("http://proxy-user:proxy-pass@127.0.0.1:7890".to_string());
        let error = LeakyError {
            message: format!(
                "stream failed secret-key {} http://proxy-user:proxy-pass@127.0.0.1:7890",
                route.token
            ),
            cause: Some(Box::new(LeakyError {
                message: "eof delegate-secret-value".to_string(),
                cause: None,
            })),
        };
        let message = stream_failure_message(&error, &route);
        assert!(message.starts_with("The model API stream failed: stream failed"));
        assert!(message.contains(": eof "));
        for secret in [
            "secret-key",
            route.token.as_str(),
            "delegate-secret-value",
            "proxy-user",
            "proxy-pass",
        ] {
            assert!(!message.contains(secret), "leaked {secret} in: {message}");
        }
        assert!(message.contains("[redacted]"));
    }

    #[tokio::test]
    async fn native_response_stream_reports_truncated_body_with_error_chain() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};

        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            let (mut stream, _) = listener.accept().await.unwrap();
            let mut request = [0u8; 2048];
            let _ = stream.read(&mut request).await.unwrap();
            stream
                .write_all(
                    b"HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\ncontent-length: 100\r\n\r\npartial",
                )
                .await
                .unwrap();
            let _ = stream.shutdown().await;
        });
        let client = reqwest::Client::builder().no_proxy().build().unwrap();
        let response = client
            .get(format!("http://{addr}/stream"))
            .send()
            .await
            .unwrap();
        let mut route = test_route();
        route.delegate_secret = Some("delegate-secret-value".to_string());
        route.proxy_url = Some("http://proxy-user:proxy-pass@127.0.0.1:7890".to_string());
        let mut body =
            native_response_stream(response, Arc::new(route), Instant::now() + Duration::from_secs(5));
        let mut payload = Vec::new();
        while let Some(frame) = body.frame().await {
            let frame = frame.expect("body frame");
            if let Ok(data) = frame.into_data() {
                payload.extend_from_slice(&data);
            }
        }
        server.await.unwrap();
        let text = String::from_utf8_lossy(&payload);
        assert!(text.contains("The model API stream failed:"));
        let lower = text.to_ascii_lowercase();
        assert!(
            lower.contains("end of file before message length reached")
                || lower.contains("error decoding response body"),
            "missing stream cause in: {text}"
        );
        assert!(!text.contains("delegate-secret-value"));
        assert!(!text.contains("proxy-pass"));
    }

    #[test]
    fn local_or_lan_target_bypasses_system_proxy_for_loopback_and_private_lan() {
        for direct in [
            "https://192.168.0.103:9000/v1/messages",
            "https://10.0.0.5:8443/v1/messages",
            "https://172.16.1.2/v1/messages",
            "https://172.31.255.254/v1/messages",
            "http://169.254.1.10/v1/messages",
            "http://127.0.0.1:8080/v1/messages",
            "http://localhost:3000/v1/messages",
            "https://kernex.local:9000/v1/messages",
            "https://[::1]:9000/v1/messages",
            "https://[fc00::1]:9000/v1/messages",
            "https://[fe80::1]:9000/v1/messages",
        ] {
            assert!(
                is_direct_local_or_lan_target(direct),
                "expected direct LAN/local bypass for {direct}"
            );
        }
        for proxied in [
            "https://api.anthropic.com/v1/messages",
            "https://8.8.8.8/v1/messages",
            "https://172.32.0.1/v1/messages",
            "https://192.169.0.1/v1/messages",
        ] {
            assert!(
                !is_direct_local_or_lan_target(proxied),
                "expected non-LAN target to keep proxy routing for {proxied}"
            );
        }
    }

    #[tokio::test]
    async fn extra_ca_pem_bundle_trusts_custom_ca_and_rejects_untrusted_tls() {
        let test_dir = std::env::temp_dir().join(format!(
            "tavro-models-ca-test-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&test_dir).unwrap();
        let ca_key = test_dir.join("ca.key");
        let ca_pem = test_dir.join("ca.pem");
        let leaf_key = test_dir.join("leaf.key");
        let leaf_csr = test_dir.join("leaf.csr");
        let leaf_pem = test_dir.join("leaf.pem");
        let ext_cfg = test_dir.join("ext.cnf");

        std::fs::write(
            &ext_cfg,
            "basicConstraints=CA:FALSE\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=IP:127.0.0.1\n",
        )
        .unwrap();

        let ca_status = std::process::Command::new("openssl")
            .args([
                "req",
                "-x509",
                "-newkey",
                "ec",
                "-pkeyopt",
                "ec_paramgen_curve:prime256v1",
                "-nodes",
                "-days",
                "1",
                "-subj",
                "/CN=Tavro Test CA",
                "-keyout",
            ])
            .arg(&ca_key)
            .arg("-out")
            .arg(&ca_pem)
            .status()
            .expect("openssl must be available");
        assert!(ca_status.success(), "openssl CA generation failed");

        let csr_status = std::process::Command::new("openssl")
            .args([
                "req",
                "-new",
                "-newkey",
                "ec",
                "-pkeyopt",
                "ec_paramgen_curve:prime256v1",
                "-nodes",
                "-subj",
                "/CN=127.0.0.1",
                "-keyout",
            ])
            .arg(&leaf_key)
            .arg("-out")
            .arg(&leaf_csr)
            .status()
            .unwrap();
        assert!(csr_status.success(), "openssl CSR generation failed");

        let sign_status = std::process::Command::new("openssl")
            .args(["x509", "-req", "-days", "1", "-CAcreateserial", "-in"])
            .arg(&leaf_csr)
            .arg("-CA")
            .arg(&ca_pem)
            .arg("-CAkey")
            .arg(&ca_key)
            .arg("-extfile")
            .arg(&ext_cfg)
            .arg("-out")
            .arg(&leaf_pem)
            .status()
            .unwrap();
        assert!(sign_status.success(), "openssl leaf signing failed");

        let loaded = load_extra_root_certificates(&[
            test_dir.join("missing-ca.pem"),
            ca_pem.clone(),
        ]);
        assert_eq!(loaded.len(), 1, "expected 1 parsed CA cert from bundle");

        let py_script = r#"
import http.server, ssl, sys
cert, key = sys.argv[1], sys.argv[2]
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header('Content-Length', '2')
        self.end_headers()
        self.wfile.write(b'ok')
    def log_message(self, *args): pass
srv = http.server.HTTPServer(('127.0.0.1', 0), H)
ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
ctx.load_cert_chain(certfile=cert, keyfile=key)
srv.socket = ctx.wrap_socket(srv.socket, server_side=True)
print(srv.server_address[1], flush=True)
srv.serve_forever()
"#;
        let mut server = std::process::Command::new("python3")
            .args(["-u", "-c", py_script])
            .arg(&leaf_pem)
            .arg(&leaf_key)
            .stdout(std::process::Stdio::piped())
            .spawn()
            .expect("python3 must be available");

        let stdout = server.stdout.take().unwrap();
        let mut reader = std::io::BufReader::new(stdout);
        let mut port_line = String::new();
        std::io::BufRead::read_line(&mut reader, &mut port_line).unwrap();
        let port: u16 = port_line.trim().parse().expect("valid server port");
        let url = format!("https://127.0.0.1:{port}/");

        let untrusted_client = build_local_http_client_with_extra_ca_paths(&[]).unwrap();
        let err = untrusted_client
            .get(&url)
            .send()
            .await
            .expect_err("untrusted self-signed CA must be rejected");
        let err_chain = format_error_chain(&err);
        assert!(
            err_chain.to_ascii_lowercase().contains("certificate")
                || err_chain.to_ascii_lowercase().contains("unknownissuer")
                || err_chain.to_ascii_lowercase().contains("tls"),
            "expected TLS verification error, got: {err_chain}"
        );

        let trusted_client =
            build_local_http_client_with_extra_ca_paths(std::slice::from_ref(&ca_pem)).unwrap();
        let resp = trusted_client
            .get(&url)
            .send()
            .await
            .expect("client with custom CA PEM must succeed");
        assert_eq!(resp.status(), StatusCode::OK);
        assert_eq!(resp.text().await.unwrap(), "ok");

        let _ = server.kill();
        let _ = server.wait();
        let _ = std::fs::remove_dir_all(&test_dir);
    }

    #[test]
    fn sanitize_proxy_bypass_strips_wildcards_and_ai_provider_domains() {
        let sanitized = sanitize_proxy_bypass_for_reqwest(
            "*, localhost, anthropic.com, *.anthropic.com, claude.ai, openai.com, chatgpt.com, *.googleapis.com, x.ai, github.com, deepseek.com, *.com, 127.0.0.1, .corp.internal",
        );
        assert_eq!(
            sanitized.as_deref(),
            Some("localhost,127.0.0.1,.corp.internal")
        );
        assert_eq!(sanitize_proxy_bypass_for_reqwest("*,anthropic.com"), None);
    }
}
