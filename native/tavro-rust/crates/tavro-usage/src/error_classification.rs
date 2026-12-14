//! Domain 7.5: Bounded HTTP/RPC error classification and credential-safe error summary redaction.
//! Pure in-memory computation: never performs network I/O or accesses OS credential stores.

use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const MAX_ERROR_INPUT_BYTES: usize = 256 * 1024;
pub const MAX_ERROR_SUMMARY_CHARS: usize = 2_048;
pub const MIN_ERROR_SUMMARY_CHARS: usize = 32;
pub const DEFAULT_ERROR_SUMMARY_CHARS: usize = 512;
pub const MAX_HTTP_ERROR_BODY_CHARS: usize = 4_000;

/// Match JavaScript `String.prototype.trim()` whitespace (BUG-006: preserve U+0085 NEL).
pub(crate) fn is_js_whitespace(ch: char) -> bool {
    matches!(
        ch,
        '\u{0009}'
            | '\u{000A}'
            | '\u{000B}'
            | '\u{000C}'
            | '\u{000D}'
            | '\u{0020}'
            | '\u{00A0}'
            | '\u{1680}'
            | '\u{2000}'..='\u{200A}'
            | '\u{2028}'
            | '\u{2029}'
            | '\u{202F}'
            | '\u{205F}'
            | '\u{3000}'
            | '\u{FEFF}'
    )
}

pub(crate) fn trim_js(value: &str) -> &str {
    value.trim_matches(is_js_whitespace)
}

fn clamp_input_bytes(text: &str) -> (&str, bool) {
    if text.len() <= MAX_ERROR_INPUT_BYTES {
        return (text, false);
    }
    let mut end = MAX_ERROR_INPUT_BYTES;
    while end > 0 && !text.is_char_boundary(end) {
        end -= 1;
    }
    (&text[..end], true)
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThrownUsageRequestErrorInput {
    #[serde(default)]
    pub error_name: Option<String>,
    #[serde(default)]
    pub message: Option<String>,
    #[serde(default)]
    pub is_syntax_error: Option<bool>,
    #[serde(default)]
    pub code: Option<String>,
    #[serde(default)]
    pub timed_out: Option<bool>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ThrownUsageRequestErrorOutput {
    pub failure_kind: String,
    pub category: String,
    pub retryable: bool,
    pub sanitized_summary: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeOAuthUsageErrorInput {
    /// `"oauth"` for HTTP OAuthUsageError, `"request"` for ClaudeUsageRequestError, otherwise `"unknown"`.
    pub kind: String,
    #[serde(default)]
    pub status: Option<u16>,
    #[serde(default)]
    pub message: Option<String>,
    #[serde(default)]
    pub request_failure_kind: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeUsageErrorClassification {
    pub failure_kind: String,
    pub should_attempt_cli_fallback: bool,
    pub should_attempt_delegated_refresh: bool,
    pub terminal: bool,
    pub sanitized_summary: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexRpcFailureInput {
    pub message: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CodexRpcFailureClassification {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub failure_kind: Option<String>,
    pub sanitized_summary: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpUsageErrorInput {
    #[serde(default)]
    pub status: Option<u16>,
    #[serde(default)]
    pub content_type: Option<String>,
    #[serde(default)]
    pub body: Option<String>,
    #[serde(default)]
    pub error_name: Option<String>,
    #[serde(default)]
    pub message: Option<String>,
    #[serde(default)]
    pub error_code: Option<String>,
    #[serde(default)]
    pub timed_out: Option<bool>,
    #[serde(default)]
    pub provider: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HttpUsageErrorClassification {
    pub failure_kind: String,
    pub category: String,
    pub retryable: bool,
    pub html_login_redirect: bool,
    pub quota_exhausted: bool,
    pub sanitized_summary: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ErrorSummaryInput {
    pub text: String,
    #[serde(default)]
    pub max_chars: Option<usize>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SanitizedErrorSummary {
    pub summary: String,
    pub redacted: bool,
    pub truncated: bool,
    pub original_chars: usize,
}

/// Detect HTML login/SSO redirect or HTML edge-block responses to prevent misparsing as JSON/SSE.
pub fn detect_html_login_redirect(content_type: Option<&str>, body_prefix: &str) -> bool {
    if let Some(ct) = content_type {
        let lower_ct = ct.to_ascii_lowercase();
        if lower_ct.contains("text/html") || lower_ct.contains("application/xhtml+xml") {
            return true;
        }
    }
    let (bounded, _) = clamp_input_bytes(body_prefix);
    let trimmed = trim_js(bounded);
    if trimmed.is_empty() {
        return false;
    }
    let sniff_len = trimmed.len().min(4_096);
    let mut end = sniff_len;
    while end > 0 && !trimmed.is_char_boundary(end) {
        end -= 1;
    }
    let head = trimmed[..end].to_ascii_lowercase();
    head.starts_with("<!doctype html")
        || head.starts_with("<html")
        || head.starts_with("<head")
        || head.starts_with("<body")
        || head.starts_with("<title")
        || (head.starts_with('<')
            && (head.contains("<html")
                || head.contains("<body")
                || head.contains("<form")
                || head.contains("sign in")
                || head.contains("log in")
                || head.contains("access denied")))
}

fn is_timeout_signal(
    error_name: Option<&str>,
    message: Option<&str>,
    code: Option<&str>,
    timed_out: Option<bool>,
) -> bool {
    if timed_out == Some(true) {
        return true;
    }
    if let Some(name) = error_name
        && matches!(name, "TimeoutError" | "AbortError")
    {
        return true;
    }
    if let Some(c) = code {
        let upper = c.to_ascii_uppercase();
        if matches!(
            upper.as_str(),
            "ETIMEDOUT" | "UND_ERR_CONNECT_TIMEOUT" | "UND_ERR_HEADERS_TIMEOUT" | "UND_ERR_BODY_TIMEOUT"
        ) {
            return true;
        }
    }
    if let Some(msg) = message {
        let lower = msg.to_ascii_lowercase();
        if lower.contains("timed out")
            || lower.contains("timeout")
            || lower.contains("err_connection_timed_out")
        {
            return true;
        }
    }
    false
}

fn is_quota_exhausted_signal(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    lower.contains("insufficient_quota")
        || lower.contains("quota_exceeded")
        || lower.contains("quota exceeded")
        || lower.contains("quota exhausted")
        || lower.contains("billing_hard_limit")
        || lower.contains("usage_limit_reached")
        || lower.contains("credit balance is too low")
}

/// Parity with `src/main/rate-limits/providers/usage-request-failure-kind.ts`.
pub fn classify_thrown_usage_request_error(
    input: &ThrownUsageRequestErrorInput,
) -> ThrownUsageRequestErrorOutput {
    let is_parse = input.is_syntax_error == Some(true)
        || input.error_name.as_deref() == Some("SyntaxError");
    let failure_kind = if is_parse { "parse" } else { "network" }.to_string();
    let is_timeout = !is_parse
        && is_timeout_signal(
            input.error_name.as_deref(),
            input.message.as_deref(),
            input.code.as_deref(),
            input.timed_out,
        );
    let category = if is_parse {
        "parse"
    } else if is_timeout {
        "timeout"
    } else {
        "network"
    }
    .to_string();
    let raw_msg = input
        .message
        .as_deref()
        .or(input.error_name.as_deref())
        .unwrap_or("request failed");
    let sanitized_summary = sanitize_error_summary(&ErrorSummaryInput {
        text: raw_msg.to_string(),
        max_chars: None,
    })
    .summary;

    ThrownUsageRequestErrorOutput {
        failure_kind,
        category,
        retryable: !is_parse,
        sanitized_summary,
    }
}

/// Parity with `src/main/rate-limits/providers/claude/claude-usage-error-classification.ts`.
pub fn classify_claude_oauth_usage_error(
    input: &ClaudeOAuthUsageErrorInput,
) -> ClaudeUsageErrorClassification {
    let raw_msg = input.message.as_deref().unwrap_or("");
    let sanitized_summary = sanitize_error_summary(&ErrorSummaryInput {
        text: raw_msg.to_string(),
        max_chars: None,
    })
    .summary;

    match input.kind.as_str() {
        "oauth" => match input.status {
            Some(429) => ClaudeUsageErrorClassification {
                failure_kind: "rate-limited".to_string(),
                should_attempt_cli_fallback: false,
                should_attempt_delegated_refresh: false,
                terminal: true,
                sanitized_summary,
            },
            Some(401) => ClaudeUsageErrorClassification {
                failure_kind: "stale-token".to_string(),
                should_attempt_cli_fallback: true,
                should_attempt_delegated_refresh: true,
                terminal: false,
                sanitized_summary,
            },
            Some(403) => {
                if raw_msg.contains("user:profile") {
                    ClaudeUsageErrorClassification {
                        failure_kind: "missing-scope".to_string(),
                        should_attempt_cli_fallback: false,
                        should_attempt_delegated_refresh: false,
                        terminal: true,
                        sanitized_summary,
                    }
                } else {
                    ClaudeUsageErrorClassification {
                        failure_kind: "stale-token".to_string(),
                        should_attempt_cli_fallback: true,
                        should_attempt_delegated_refresh: true,
                        terminal: false,
                        sanitized_summary,
                    }
                }
            }
            Some(status) if status >= 500 => ClaudeUsageErrorClassification {
                failure_kind: "server".to_string(),
                should_attempt_cli_fallback: true,
                should_attempt_delegated_refresh: false,
                terminal: false,
                sanitized_summary,
            },
            _ => ClaudeUsageErrorClassification {
                failure_kind: "usage-unavailable".to_string(),
                should_attempt_cli_fallback: false,
                should_attempt_delegated_refresh: false,
                terminal: true,
                sanitized_summary,
            },
        },
        "request" => {
            let kind = match input.request_failure_kind.as_deref() {
                Some("parse") => "parse",
                Some("network") | None => "network",
                Some(other) => other,
            };
            ClaudeUsageErrorClassification {
                failure_kind: kind.to_string(),
                should_attempt_cli_fallback: true,
                should_attempt_delegated_refresh: false,
                terminal: false,
                sanitized_summary,
            }
        }
        _ => ClaudeUsageErrorClassification {
            failure_kind: "unknown".to_string(),
            should_attempt_cli_fallback: true,
            should_attempt_delegated_refresh: false,
            terminal: false,
            sanitized_summary,
        },
    }
}

fn is_ascii_word_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_'
}

fn contains_ascii_phrase_word_boundary(haystack_lower: &str, needle_lower: &str) -> bool {
    let h = haystack_lower.as_bytes();
    let n = needle_lower.as_bytes();
    if n.is_empty() || n.len() > h.len() {
        return false;
    }
    let mut start = 0;
    while let Some(pos) = haystack_lower[start..].find(needle_lower) {
        let abs = start + pos;
        let left_ok = abs == 0 || !is_ascii_word_byte(h[abs - 1]);
        let right_idx = abs + n.len();
        let right_ok = right_idx == h.len() || !is_ascii_word_byte(h[right_idx]);
        if left_ok && right_ok {
            return true;
        }
        start = abs + 1;
    }
    false
}

/// Parity with `src/main/rate-limits/providers/codex/codex-rpc-failure-kind.ts`.
pub fn classify_codex_rpc_failure_kind(
    input: &CodexRpcFailureInput,
) -> CodexRpcFailureClassification {
    let (bounded, _) = clamp_input_bytes(&input.message);
    let lower = bounded.to_ascii_lowercase();
    let is_transport = contains_ascii_phrase_word_boundary(&lower, "error sending request")
        || contains_ascii_phrase_word_boundary(&lower, "request or response body error");
    let sanitized_summary = sanitize_error_summary(&ErrorSummaryInput {
        text: bounded.to_string(),
        max_chars: None,
    })
    .summary;

    CodexRpcFailureClassification {
        failure_kind: if is_transport {
            Some("network".to_string())
        } else {
            None
        },
        sanitized_summary,
    }
}

fn extract_json_error_type(body: &str) -> Option<String> {
    if body.is_empty() || body.chars().count() > MAX_HTTP_ERROR_BODY_CHARS {
        return None;
    }
    let parsed: Value = serde_json::from_str(body).ok()?;
    parsed
        .get("error")
        .and_then(|e| e.get("type"))
        .and_then(|t| t.as_str())
        .map(ToString::to_string)
}

/// Unified HTTP/transport usage error classifier covering 401/403/429/5xx/timeout/quota/HTML-redirect/network/parse.
pub fn classify_http_usage_error(input: &HttpUsageErrorInput) -> HttpUsageErrorClassification {
    let body = input.body.as_deref().unwrap_or("");
    let message = input.message.as_deref().unwrap_or("");
    let combined_for_summary = if !message.is_empty() { message } else { body };
    let sanitized_summary = sanitize_error_summary(&ErrorSummaryInput {
        text: combined_for_summary.to_string(),
        max_chars: None,
    })
    .summary;
    let html_login_redirect = detect_html_login_redirect(input.content_type.as_deref(), body);
    let quota_exhausted = is_quota_exhausted_signal(body) || is_quota_exhausted_signal(message);

    if let Some(status) = input.status {
        let json_error_type = extract_json_error_type(body);
        if json_error_type.as_deref() == Some("EntitlementError") {
            return HttpUsageErrorClassification {
                failure_kind: "no-subscription".to_string(),
                category: "entitlement".to_string(),
                retryable: false,
                html_login_redirect,
                quota_exhausted,
                sanitized_summary,
            };
        }
        if json_error_type.as_deref() == Some("AuthError") {
            return HttpUsageErrorClassification {
                failure_kind: "stale-token".to_string(),
                category: "auth".to_string(),
                retryable: false,
                html_login_redirect,
                quota_exhausted,
                sanitized_summary,
            };
        }
        if (200..300).contains(&status) && html_login_redirect {
            return HttpUsageErrorClassification {
                failure_kind: "stale-token".to_string(),
                category: "html_login_redirect".to_string(),
                retryable: false,
                html_login_redirect: true,
                quota_exhausted: false,
                sanitized_summary,
            };
        }
        return match status {
            401 => HttpUsageErrorClassification {
                failure_kind: "stale-token".to_string(),
                category: "auth".to_string(),
                retryable: false,
                html_login_redirect,
                quota_exhausted: false,
                sanitized_summary,
            },
            403 => {
                if message.contains("user:profile") || body.contains("user:profile") {
                    HttpUsageErrorClassification {
                        failure_kind: "missing-scope".to_string(),
                        category: "auth".to_string(),
                        retryable: false,
                        html_login_redirect,
                        quota_exhausted: false,
                        sanitized_summary,
                    }
                } else if html_login_redirect {
                    HttpUsageErrorClassification {
                        failure_kind: "usage-unavailable".to_string(),
                        category: "edge_block".to_string(),
                        retryable: false,
                        html_login_redirect: true,
                        quota_exhausted: false,
                        sanitized_summary,
                    }
                } else {
                    HttpUsageErrorClassification {
                        failure_kind: "stale-token".to_string(),
                        category: "auth".to_string(),
                        retryable: false,
                        html_login_redirect: false,
                        quota_exhausted,
                        sanitized_summary,
                    }
                }
            }
            408 => HttpUsageErrorClassification {
                failure_kind: "network".to_string(),
                category: "timeout".to_string(),
                retryable: true,
                html_login_redirect,
                quota_exhausted: false,
                sanitized_summary,
            },
            429 => HttpUsageErrorClassification {
                failure_kind: "rate-limited".to_string(),
                category: if quota_exhausted {
                    "quota_exhausted"
                } else {
                    "rate_limited"
                }
                .to_string(),
                retryable: !quota_exhausted,
                html_login_redirect,
                quota_exhausted,
                sanitized_summary,
            },
            500..=599 => HttpUsageErrorClassification {
                failure_kind: "server".to_string(),
                category: "server".to_string(),
                retryable: true,
                html_login_redirect,
                quota_exhausted: false,
                sanitized_summary,
            },
            _ => HttpUsageErrorClassification {
                failure_kind: "usage-unavailable".to_string(),
                category: "http_error".to_string(),
                retryable: false,
                html_login_redirect,
                quota_exhausted,
                sanitized_summary,
            },
        };
    }

    if input.error_name.as_deref() == Some("SyntaxError") {
        return HttpUsageErrorClassification {
            failure_kind: "parse".to_string(),
            category: "parse".to_string(),
            retryable: false,
            html_login_redirect,
            quota_exhausted,
            sanitized_summary,
        };
    }

    let timed_out = is_timeout_signal(
        input.error_name.as_deref(),
        input.message.as_deref(),
        input.error_code.as_deref(),
        input.timed_out,
    );
    HttpUsageErrorClassification {
        failure_kind: "network".to_string(),
        category: if timed_out { "timeout" } else { "network" }.to_string(),
        retryable: true,
        html_login_redirect,
        quota_exhausted,
        sanitized_summary,
    }
}

fn is_token_char(b: u8) -> bool {
    b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'~' | b'+' | b'/' | b'=' | b'-')
}

fn is_secret_header_or_key(lower_key: &str) -> bool {
    matches!(
        lower_key,
        "authorization"
            | "proxy-authorization"
            | "cookie"
            | "set-cookie"
            | "x-api-key"
            | "api-key"
            | "api_key"
            | "apikey"
            | "access_token"
            | "access-token"
            | "refresh_token"
            | "refresh-token"
            | "id_token"
            | "id-token"
            | "client_secret"
            | "client-secret"
            | "token"
            | "secret"
            | "password"
            | "passwd"
            | "private_key"
            | "private-key"
    )
}

fn redact_pem_blocks(input: &str, redacted: &mut bool) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(start) = rest.find("-----BEGIN ") {
        out.push_str(&rest[..start]);
        *redacted = true;
        out.push_str("[redacted:pem]");
        let after_begin = &rest[start + "-----BEGIN ".len()..];
        if let Some(end_marker) = after_begin.find("-----END ") {
            let after_end = &after_begin[end_marker + "-----END ".len()..];
            if let Some(close) = after_end.find("-----") {
                rest = &after_end[close + 5..];
                continue;
            }
        }
        rest = "";
        break;
    }
    out.push_str(rest);
    out
}

fn redact_url_userinfo(input: &str, redacted: &mut bool) -> String {
    let mut out = String::with_capacity(input.len());
    let mut cursor = 0;
    let bytes = input.as_bytes();
    while cursor < input.len() {
        let rem = &input[cursor..];
        let proto_len = if rem.starts_with("https://") {
            Some(8)
        } else if rem.starts_with("http://") {
            Some(7)
        } else {
            None
        };
        if let Some(plen) = proto_len {
            let after = cursor + plen;
            let mut scan = after;
            let mut at_pos = None;
            while scan < bytes.len() {
                let b = bytes[scan];
                if b == b'@' {
                    at_pos = Some(scan);
                    break;
                }
                if b == b'/' || b.is_ascii_whitespace() || b == b'"' || b == b'\'' {
                    break;
                }
                scan += 1;
            }
            if let Some(at) = at_pos {
                let userinfo = &input[after..at];
                if !userinfo.is_empty() && userinfo != "[redacted]" {
                    out.push_str(&input[cursor..after]);
                    out.push_str("[redacted]@");
                    *redacted = true;
                    cursor = at + 1;
                    continue;
                }
            }
        }
        let ch = rem.chars().next().unwrap();
        out.push(ch);
        cursor += ch.len_utf8();
    }
    out
}

fn redact_auth_schemes(input: &str, redacted: &mut bool) -> String {
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        let left_ok = i == 0 || !is_ascii_word_byte(bytes[i - 1]);
        if left_ok {
            let rem_bytes = &bytes[i..];
            let scheme = if rem_bytes.len() >= 7
                && rem_bytes[..6].eq_ignore_ascii_case(b"bearer")
            {
                Some((6, "[redacted:bearer]"))
            } else if rem_bytes.len() >= 6 && rem_bytes[..5].eq_ignore_ascii_case(b"basic") {
                Some((5, "[redacted:basic-auth]"))
            } else {
                None
            };
            if let Some((slen, tag)) = scheme {
                let mut j = i + slen;
                let ws_start = j;
                while j < bytes.len() && (bytes[j] == b' ' || bytes[j] == b'\t') {
                    j += 1;
                }
                if j > ws_start && j < bytes.len() && is_token_char(bytes[j]) {
                    let tok_start = j;
                    while j < bytes.len() && is_token_char(bytes[j]) {
                        j += 1;
                    }
                    if j > tok_start {
                        out.push_str(tag);
                        *redacted = true;
                        i = j;
                        continue;
                    }
                }
            }
        }
        let ch = input[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn redact_provider_tokens(input: &str, redacted: &mut bool) -> String {
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        let left_ok = i == 0 || !is_ascii_word_byte(bytes[i - 1]);
        if left_ok {
            let rem = &input[i..];
            let matched: Option<(usize, &str)> = if rem.starts_with("sk-ant-") {
                let len = rem
                    .bytes()
                    .take_while(|b| b.is_ascii_alphanumeric() || *b == b'_' || *b == b'-')
                    .count();
                if len >= 20 {
                    Some((len, "[redacted:anthropic-key]"))
                } else {
                    None
                }
            } else if rem.starts_with("sk-proj-") || rem.starts_with("sk-") {
                let len = rem
                    .bytes()
                    .take_while(|b| b.is_ascii_alphanumeric() || *b == b'_' || *b == b'-')
                    .count();
                if len >= 20 {
                    Some((len, "[redacted:openai-key]"))
                } else {
                    None
                }
            } else if rem.starts_with("github_pat_") {
                let len = rem
                    .bytes()
                    .take_while(|b| b.is_ascii_alphanumeric() || *b == b'_')
                    .count();
                if len >= 25 {
                    Some((len, "[redacted:github-token]"))
                } else {
                    None
                }
            } else if rem.len() >= 40
                && rem.starts_with("gh")
                && matches!(bytes[i + 2], b'p' | b'o' | b'u' | b's' | b'r')
                && bytes[i + 3] == b'_'
            {
                let len = rem.bytes().take_while(|b| b.is_ascii_alphanumeric() || *b == b'_').count();
                if len >= 40 {
                    Some((len, "[redacted:github-token]"))
                } else {
                    None
                }
            } else if rem.starts_with("AKIA") && rem.len() >= 20 {
                let tail_ok = rem.as_bytes()[4..20]
                    .iter()
                    .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit());
                if tail_ok {
                    Some((20, "[redacted:aws-access-key-id]"))
                } else {
                    None
                }
            } else if rem.starts_with("eyJ") {
                let len = rem
                    .bytes()
                    .take_while(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.'))
                    .count();
                let segs: Vec<&str> = rem[..len].split('.').collect();
                if segs.len() == 3 && segs.iter().all(|s| s.len() >= 10) {
                    Some((len, "[redacted:jwt]"))
                } else {
                    None
                }
            } else if rem.starts_with("Fe26.2**") {
                let len = rem
                    .bytes()
                    .take_while(|b| !b.is_ascii_whitespace() && !matches!(b, b';' | b'"' | b'\'' | b','))
                    .count();
                if len >= 16 {
                    Some((len, "[redacted:cookie-token]"))
                } else {
                    None
                }
            } else if rem.len() >= 15
                && rem.starts_with("xox")
                && matches!(bytes[i + 3], b'b' | b'a' | b'p' | b'r' | b's' | b'o' | b'e')
                && bytes[i + 4] == b'-'
            {
                let len = rem
                    .bytes()
                    .take_while(|b| b.is_ascii_alphanumeric() || *b == b'-')
                    .count();
                if len >= 15 {
                    Some((len, "[redacted:slack-token]"))
                } else {
                    None
                }
            } else {
                None
            };

            if let Some((len, tag)) = matched {
                out.push_str(tag);
                *redacted = true;
                i += len;
                continue;
            }
        }
        let ch = input[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn redact_labeled_secrets(input: &str, redacted: &mut bool) -> String {
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        // Handle JSON or header/query key-value assignments: "key": "val", key: val, key=val
        let quote_wrapped = bytes[i] == b'"' || bytes[i] == b'\'';
        let key_start = if quote_wrapped { i + 1 } else { i };
        let left_ok = i == 0
            || quote_wrapped
            || (!bytes[i - 1].is_ascii_alphanumeric() && bytes[i - 1] != b'_' && bytes[i - 1] != b'-');
        if left_ok && key_start < bytes.len() && bytes[key_start].is_ascii_alphabetic() {
            let mut k = key_start;
            while k < bytes.len()
                && (bytes[k].is_ascii_alphanumeric() || bytes[k] == b'_' || bytes[k] == b'-')
            {
                k += 1;
            }
            let key_end = k;
            if quote_wrapped {
                if k < bytes.len() && bytes[k] == bytes[i] {
                    k += 1;
                } else {
                    let ch = input[i..].chars().next().unwrap();
                    out.push(ch);
                    i += ch.len_utf8();
                    continue;
                }
            }
            let lower_key = input[key_start..key_end].to_ascii_lowercase();
            if is_secret_header_or_key(&lower_key) {
                let mut sep = k;
                while sep < bytes.len() && (bytes[sep] == b' ' || bytes[sep] == b'\t') {
                    sep += 1;
                }
                if sep < bytes.len() && (bytes[sep] == b':' || bytes[sep] == b'=') {
                    let sep_char = bytes[sep];
                    let mut val_start = sep + 1;
                    while val_start < bytes.len()
                        && (bytes[val_start] == b' ' || bytes[val_start] == b'\t')
                    {
                        val_start += 1;
                    }
                    if val_start < bytes.len() {
                        if bytes[val_start] == b'"' || bytes[val_start] == b'\'' {
                            let vquote = bytes[val_start];
                            let mut v = val_start + 1;
                            while v < bytes.len() {
                                if bytes[v] == b'\\' && v + 1 < bytes.len() {
                                    v += 2;
                                    continue;
                                }
                                if bytes[v] == vquote {
                                    break;
                                }
                                v += 1;
                            }
                            let val_inner = &input[val_start + 1..v];
                            if !val_inner.is_empty() && !val_inner.starts_with("[redacted") {
                                out.push_str(&input[i..=val_start]);
                                out.push_str("[redacted]");
                                if v < bytes.len() && bytes[v] == vquote {
                                    out.push(vquote as char);
                                    i = v + 1;
                                } else {
                                    i = v;
                                }
                                *redacted = true;
                                continue;
                            }
                        } else {
                            let is_header = sep_char == b':'
                                && matches!(
                                    lower_key.as_str(),
                                    "authorization" | "proxy-authorization" | "cookie" | "set-cookie"
                                );
                            let mut v = val_start;
                            while v < bytes.len() {
                                let b = bytes[v];
                                if b == b'\n' || b == b'\r' {
                                    break;
                                }
                                if !is_header
                                    && (b.is_ascii_whitespace()
                                        || matches!(b, b',' | b';' | b'&' | b'}' | b']' | b')'))
                                {
                                    break;
                                }
                                v += 1;
                            }
                            let val_slice = &input[val_start..v];
                            if !val_slice.is_empty() && !val_slice.starts_with("[redacted") {
                                out.push_str(&input[i..val_start]);
                                out.push_str("[redacted]");
                                *redacted = true;
                                i = v;
                                continue;
                            }
                        }
                    }
                }
            }
        }
        let ch = input[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

/// Redact sensitive credentials and enforce strict bounded length (BUG-001 + zero-secret leakage).
pub fn sanitize_error_summary(input: &ErrorSummaryInput) -> SanitizedErrorSummary {
    let original_chars = input.text.chars().count();
    let max_chars = input
        .max_chars
        .unwrap_or(DEFAULT_ERROR_SUMMARY_CHARS)
        .clamp(MIN_ERROR_SUMMARY_CHARS, MAX_ERROR_SUMMARY_CHARS);
    let (bounded_input, input_truncated) = clamp_input_bytes(&input.text);
    let mut redacted = false;

    let step1 = redact_pem_blocks(bounded_input, &mut redacted);
    let step2 = redact_provider_tokens(&step1, &mut redacted);
    let step3 = redact_auth_schemes(&step2, &mut redacted);
    let step4 = redact_url_userinfo(&step3, &mut redacted);
    let step5 = redact_labeled_secrets(&step4, &mut redacted);

    let trimmed = trim_js(&step5);
    let char_count = trimmed.chars().count();
    let (summary, truncated) = if char_count > max_chars {
        let keep = max_chars.saturating_sub(1);
        let mut s: String = trimmed.chars().take(keep).collect();
        s.push('…');
        (s, true)
    } else {
        (trimmed.to_string(), input_truncated)
    };

    SanitizedErrorSummary {
        summary,
        redacted,
        truncated,
        original_chars,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_thrown_usage_request_errors_with_js_parity() {
        let syntax = classify_thrown_usage_request_error(&ThrownUsageRequestErrorInput {
            error_name: Some("SyntaxError".to_string()),
            message: Some("Unexpected token < in JSON".to_string()),
            is_syntax_error: Some(true),
            code: None,
            timed_out: None,
        });
        assert_eq!(syntax.failure_kind, "parse");
        assert_eq!(syntax.category, "parse");
        assert!(!syntax.retryable);

        let timeout = classify_thrown_usage_request_error(&ThrownUsageRequestErrorInput {
            error_name: Some("TypeError".to_string()),
            message: Some("fetch failed: net::ERR_CONNECTION_TIMED_OUT".to_string()),
            is_syntax_error: Some(false),
            code: Some("ETIMEDOUT".to_string()),
            timed_out: None,
        });
        assert_eq!(timeout.failure_kind, "network");
        assert_eq!(timeout.category, "timeout");
        assert!(timeout.retryable);
    }

    #[test]
    fn classifies_claude_oauth_errors_401_403_429_5xx() {
        let r429 = classify_claude_oauth_usage_error(&ClaudeOAuthUsageErrorInput {
            kind: "oauth".to_string(),
            status: Some(429),
            message: Some("Claude usage is rate limited right now.".to_string()),
            request_failure_kind: None,
        });
        assert_eq!(r429.failure_kind, "rate-limited");
        assert!(r429.terminal);
        assert!(!r429.should_attempt_cli_fallback);

        let r401 = classify_claude_oauth_usage_error(&ClaudeOAuthUsageErrorInput {
            kind: "oauth".to_string(),
            status: Some(401),
            message: Some("Unauthorized".to_string()),
            request_failure_kind: None,
        });
        assert_eq!(r401.failure_kind, "stale-token");
        assert!(!r401.terminal);
        assert!(r401.should_attempt_delegated_refresh);

        let r403_scope = classify_claude_oauth_usage_error(&ClaudeOAuthUsageErrorInput {
            kind: "oauth".to_string(),
            status: Some(403),
            message: Some("OAuth token missing user:profile scope".to_string()),
            request_failure_kind: None,
        });
        assert_eq!(r403_scope.failure_kind, "missing-scope");
        assert!(r403_scope.terminal);

        let r403_stale = classify_claude_oauth_usage_error(&ClaudeOAuthUsageErrorInput {
            kind: "oauth".to_string(),
            status: Some(403),
            message: Some("Forbidden".to_string()),
            request_failure_kind: None,
        });
        assert_eq!(r403_stale.failure_kind, "stale-token");
        assert!(r403_stale.should_attempt_delegated_refresh);

        let r503 = classify_claude_oauth_usage_error(&ClaudeOAuthUsageErrorInput {
            kind: "oauth".to_string(),
            status: Some(503),
            message: Some("Service Unavailable".to_string()),
            request_failure_kind: None,
        });
        assert_eq!(r503.failure_kind, "server");
        assert!(r503.should_attempt_cli_fallback);
        assert!(!r503.should_attempt_delegated_refresh);
    }

    #[test]
    fn classifies_codex_rpc_transport_errors() {
        let net = classify_codex_rpc_failure_kind(&CodexRpcFailureInput {
            message: "Error sending request for url (https://api.openai.com)".to_string(),
        });
        assert_eq!(net.failure_kind.as_deref(), Some("network"));

        let body_err = classify_codex_rpc_failure_kind(&CodexRpcFailureInput {
            message: "request or response body error: unexpected EOF".to_string(),
        });
        assert_eq!(body_err.failure_kind.as_deref(), Some("network"));

        let http_err = classify_codex_rpc_failure_kind(&CodexRpcFailureInput {
            message: "unexpected status 401 Unauthorized".to_string(),
        });
        assert_eq!(http_err.failure_kind, None);
    }

    #[test]
    fn redacts_secrets_and_bounds_summary_idempotently() {
        let raw = "HTTP 401 failed: Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc1234567890 \
                   Cookie: __Host-console_session=Fe26.2**secretpayload123456; auth=mysecret \
                   api_key=sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789012345 \
                   https://alice:hunter2@proxy.internal/v1";
        let first = sanitize_error_summary(&ErrorSummaryInput {
            text: raw.to_string(),
            max_chars: Some(200),
        });
        assert!(first.redacted);
        assert!(!first.summary.contains("eyJhbGciOiJIUzI1NiJ9"));
        assert!(!first.summary.contains("Fe26.2**"));
        assert!(!first.summary.contains("sk-ant-api03"));
        assert!(!first.summary.contains("hunter2"));
        assert!(first.summary.chars().count() <= 200);

        // Idempotent second pass
        let second = sanitize_error_summary(&ErrorSummaryInput {
            text: first.summary.clone(),
            max_chars: Some(200),
        });
        assert_eq!(first.summary, second.summary);
    }

    #[test]
    fn detects_html_login_redirect_and_quota_exhaustion() {
        let html_200 = classify_http_usage_error(&HttpUsageErrorInput {
            status: Some(200),
            content_type: Some("text/html; charset=utf-8".to_string()),
            body: Some("<!DOCTYPE html><html><title>Sign in</title></html>".to_string()),
            error_name: None,
            message: None,
            error_code: None,
            timed_out: None,
            provider: Some("opencode-go".to_string()),
        });
        assert!(html_200.html_login_redirect);
        assert_eq!(html_200.failure_kind, "stale-token");
        assert_eq!(html_200.category, "html_login_redirect");

        let quota = classify_http_usage_error(&HttpUsageErrorInput {
            status: Some(429),
            content_type: Some("application/json".to_string()),
            body: Some(r#"{"error":{"code":"insufficient_quota","message":"quota exceeded"}}"#.to_string()),
            error_name: None,
            message: None,
            error_code: None,
            timed_out: None,
            provider: Some("openai".to_string()),
        });
        assert_eq!(quota.failure_kind, "rate-limited");
        assert!(quota.quota_exhausted);
        assert!(!quota.retryable);
    }

    #[test]
    fn preserves_nel_whitespace_js_parity() {
        let out = sanitize_error_summary(&ErrorSummaryInput {
            text: "  error\u{0085} ".to_string(),
            max_chars: Some(100),
        });
        assert_eq!(out.summary, "error\u{0085}");
    }
}
