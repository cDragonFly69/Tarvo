//! Deterministic SSH reconnect error classification with JS parity.

use serde::{Deserialize, Serialize};

pub const MAX_ERROR_MESSAGE_BYTES: usize = 1024 * 1024;

const TRANSIENT_ERROR_CODES: &[&str] = &[
    "ETIMEDOUT",
    "ECONNREFUSED",
    "ECONNRESET",
    "EHOSTUNREACH",
    "ENETUNREACH",
    "EAI_AGAIN",
];

const SYSTEM_SSH_FALLBACK_ERROR_CODES: &[&str] = &["EHOSTUNREACH", "ENETUNREACH"];

const DEFINITE_HOST_FAILURE_CODES: &[&str] = &["EHOSTUNREACH", "ENETUNREACH", "EAI_AGAIN"];

const DEFINITE_HOST_FAILURE_FRAGMENTS: &[&str] = &[
    "no route to host",
    "network is unreachable",
    "network is down",
    "host is down",
    "temporary failure in name resolution",
    "name or service not known",
    "nodename nor servname",
    "could not resolve hostname",
];

const EXTRA_NETWORK_LIKE_ERROR_FRAGMENTS: &[&str] = &[
    "system ssh connection timed out",
    "timed out while waiting for handshake",
    "connection timed out",
    "operation timed out",
    "connection refused",
    "connection reset",
    "broken pipe",
    "kex_exchange_identification",
    "ssh_exchange_identification",
    "lost connection",
    "connection lost before handshake",
    "remote end closed",
    "connection closed by remote",
];

const PERMISSION_DENIED_AUTH_METHODS: &[&str] = &[
    "publickey",
    "password",
    "keyboard-interactive",
    "gssapi",
    "hostbased",
];

const OPENSSH_HOST_CONNECT_SUFFIXES: &[&str] = &[
    "connection timed out",
    "connection refused",
    "connection reset by peer",
    "connection reset",
    "operation timed out",
];

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshErrorInput {
    pub message: String,
    #[serde(default)]
    pub code: Option<String>,
    #[serde(default)]
    pub level: Option<String>,
    #[serde(default)]
    pub is_host_key_verification_error: bool,
    #[serde(default)]
    pub target_gssapi_authentication: Option<bool>,
    #[serde(default)]
    pub resolved_gssapi_authentication: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshErrorClassification {
    pub is_passphrase_error: bool,
    pub is_auth_error: bool,
    pub is_agent_fallback_error: bool,
    pub is_transient_error: bool,
    pub is_system_ssh_fallback_error: bool,
    pub is_ssh2_algorithm_negotiation_error: bool,
    pub is_gssapi_system_ssh_fallback_candidate: bool,
    pub is_transient_reconnect_error: bool,
    pub is_definite_system_ssh_host_failure: bool,
}

fn is_js_ascii_word_byte(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || byte == b'_'
}

fn is_js_line_terminator(ch: char) -> bool {
    matches!(ch, '\n' | '\r' | '\u{2028}' | '\u{2029}')
}

/// Equivalent to JS regex:
/// `/permission denied(?:, please try again\.?| \([^)]*(?:publickey|password|keyboard-interactive|gssapi|hostbased)[^)]*\))/`
fn matches_permission_denied_auth(msg_lower: &str) -> bool {
    const PREFIX: &str = "permission denied";
    let mut search_from = 0;
    while let Some(rel) = msg_lower[search_from..].find(PREFIX) {
        let after = search_from + rel + PREFIX.len();
        let rest = &msg_lower[after..];
        if rest.starts_with(", please try again") {
            return true;
        }
        if let Some(after_open) = rest.strip_prefix(" (")
            && let Some(close_idx) = after_open.find(')')
        {
            let inside = &after_open[..close_idx];
            if PERMISSION_DENIED_AUTH_METHODS
                .iter()
                .any(|method| inside.contains(method))
            {
                return true;
            }
        }
        search_from = after;
    }
    false
}

/// Equivalent to JS regex:
/// `/\bconnect to host .+? port \d+: (?:connection (?:timed out|refused|reset(?: by peer)?)|operation timed out)\b/i`
fn matches_openssh_host_connect_failure(msg_lower: &str) -> bool {
    const NEEDLE: &str = "connect to host ";
    const PORT_SEP: &str = " port ";
    let bytes = msg_lower.as_bytes();
    let mut search_from = 0;
    while let Some(rel) = msg_lower[search_from..].find(NEEDLE) {
        let start = search_from + rel;
        let has_leading_boundary = start == 0 || !is_js_ascii_word_byte(bytes[start - 1]);
        if has_leading_boundary {
            let host_start = start + NEEDLE.len();
            let line_end = msg_lower[host_start..]
                .find(is_js_line_terminator)
                .map_or(msg_lower.len(), |offset| host_start + offset);
            let line = &msg_lower[host_start..line_end];
            let mut port_search = 1; // `.+?` requires at least 1 char before ` port `
            while port_search < line.len() {
                if let Some(port_rel) = line[port_search..].find(PORT_SEP) {
                    let after_port = port_search + port_rel + PORT_SEP.len();
                    let digits_len = line[after_port..]
                        .bytes()
                        .take_while(|b| b.is_ascii_digit())
                        .count();
                    if digits_len > 0 {
                        let after_digits = &line[after_port + digits_len..];
                        if let Some(reason_part) = after_digits.strip_prefix(": ") {
                            for suffix in OPENSSH_HOST_CONNECT_SUFFIXES {
                                if let Some(trailing) = reason_part.strip_prefix(suffix) {
                                    let trailing_ok = trailing
                                        .as_bytes()
                                        .first()
                                        .is_none_or(|b| !is_js_ascii_word_byte(*b));
                                    if trailing_ok {
                                        return true;
                                    }
                                }
                            }
                        }
                    }
                    port_search = port_search + port_rel + 1;
                } else {
                    break;
                }
            }
        }
        search_from = start + NEEDLE.len();
    }
    false
}

pub fn classify_ssh_error(input: &SshErrorInput) -> Result<SshErrorClassification, String> {
    if input.message.len() > MAX_ERROR_MESSAGE_BYTES {
        return Err(format!(
            "SSH error message length {} exceeds limit {MAX_ERROR_MESSAGE_BYTES}",
            input.message.len()
        ));
    }
    let message = input.message.as_str();
    let msg_lower = message.to_lowercase();
    let code = input.code.as_deref();
    let level = input.level.as_deref();

    let is_passphrase_error = msg_lower.contains("passphrase")
        || msg_lower.contains("encrypted key")
        || msg_lower.contains("bad decrypt");

    let is_auth_error = msg_lower.contains("all configured authentication methods failed")
        || msg_lower.contains("authentication failed")
        || msg_lower.contains("too many authentication failures")
        || matches_permission_denied_auth(&msg_lower)
        || level == Some("client-authentication");

    let is_agent_fallback_error = is_auth_error || level == Some("agent");

    let is_transient_error = level == Some("client-timeout")
        || message == "Timed out while waiting for SSH authentication"
        || code.is_some_and(|c| TRANSIENT_ERROR_CODES.contains(&c))
        || message.contains("ETIMEDOUT")
        || message.contains("ECONNREFUSED")
        || message.contains("ECONNRESET");

    let is_system_ssh_fallback_error = code
        .is_some_and(|c| SYSTEM_SSH_FALLBACK_ERROR_CODES.contains(&c))
        || message.contains("EHOSTUNREACH")
        || message.contains("ENETUNREACH");

    let is_ssh2_algorithm_negotiation_error =
        message.starts_with("Handshake failed: no matching ");

    let is_gssapi_system_ssh_fallback_candidate = if input.target_gssapi_authentication == Some(true)
    {
        false
    } else {
        (is_auth_error || is_passphrase_error) && input.resolved_gssapi_authentication == Some(true)
    };

    let is_transient_reconnect_error = if input.is_host_key_verification_error
        || is_auth_error
        || is_passphrase_error
    {
        false
    } else if is_transient_error {
        true
    } else {
        msg_lower == "system ssh probe failed (exit 255)."
            || DEFINITE_HOST_FAILURE_FRAGMENTS
                .iter()
                .any(|fragment| msg_lower.contains(fragment))
            || EXTRA_NETWORK_LIKE_ERROR_FRAGMENTS
                .iter()
                .any(|fragment| msg_lower.contains(fragment))
    };

    let is_definite_system_ssh_host_failure = code
        .is_some_and(|c| DEFINITE_HOST_FAILURE_CODES.contains(&c))
        || DEFINITE_HOST_FAILURE_FRAGMENTS
            .iter()
            .any(|fragment| msg_lower.contains(fragment))
        || matches_openssh_host_connect_failure(&msg_lower);

    Ok(SshErrorClassification {
        is_passphrase_error,
        is_auth_error,
        is_agent_fallback_error,
        is_transient_error,
        is_system_ssh_fallback_error,
        is_ssh2_algorithm_negotiation_error,
        is_gssapi_system_ssh_fallback_candidate,
        is_transient_reconnect_error,
        is_definite_system_ssh_host_failure,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn base_input(message: &str) -> SshErrorInput {
        SshErrorInput {
            message: message.to_string(),
            code: None,
            level: None,
            is_host_key_verification_error: false,
            target_gssapi_authentication: None,
            resolved_gssapi_authentication: None,
        }
    }

    #[test]
    fn classifies_auth_passphrase_and_gssapi_fallback() {
        let mut input = base_input("Permission denied (publickey,keyboard-interactive).");
        input.resolved_gssapi_authentication = Some(true);
        let res = classify_ssh_error(&input).unwrap();
        assert!(res.is_auth_error);
        assert!(res.is_agent_fallback_error);
        assert!(res.is_gssapi_system_ssh_fallback_candidate);
        assert!(!res.is_transient_reconnect_error);

        // Explicit per-host GSSAPI disables fallback candidate.
        input.target_gssapi_authentication = Some(true);
        let res2 = classify_ssh_error(&input).unwrap();
        assert!(!res2.is_gssapi_system_ssh_fallback_candidate);

        let pass = classify_ssh_error(&base_input("Cannot parse privateKey: bad decrypt")).unwrap();
        assert!(pass.is_passphrase_error);
        assert!(!pass.is_transient_reconnect_error);
    }

    #[test]
    fn host_key_verification_error_overrides_network_prose() {
        let mut input = base_input("Connection reset by peer during host key check");
        input.is_host_key_verification_error = true;
        let res = classify_ssh_error(&input).unwrap();
        assert!(!res.is_transient_reconnect_error);
    }

    #[test]
    fn classifies_openssh_prose_and_errno_codes() {
        let prose =
            classify_ssh_error(&base_input("ssh: connect to host example.com port 22: Connection timed out"))
                .unwrap();
        assert!(prose.is_transient_reconnect_error);
        assert!(prose.is_definite_system_ssh_host_failure);

        let exit255 = classify_ssh_error(&base_input("System SSH probe failed (exit 255).")).unwrap();
        assert!(exit255.is_transient_reconnect_error);
        assert!(!exit255.is_definite_system_ssh_host_failure);

        // Bare "connection closed by" (e.g. MaxStartups) must not be treated as transient.
        let closed = classify_ssh_error(&base_input("Connection closed by 10.0.0.1 port 22")).unwrap();
        assert!(!closed.is_transient_reconnect_error);

        let remote_closed =
            classify_ssh_error(&base_input("Connection closed by remote host")).unwrap();
        assert!(remote_closed.is_transient_reconnect_error);
    }

    #[test]
    fn rejects_oversized_error_message() {
        let input = base_input(&"x".repeat(MAX_ERROR_MESSAGE_BYTES + 1));
        assert!(classify_ssh_error(&input).is_err());
    }
}
