//! Mobile/Web pairing offer codec, host access link verification, runtime status
//! compatibility checks, relay phone protocol validation, compressed frame header
//! codec, bounded streaming relay frame decoder, and E2EE outbound memory budget.

use crate::ssh_host_keys::{decode_canonical_base64, encode_base64};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::BTreeMap;

pub const PAIRING_OFFER_VERSION: u32 = 2;
pub const PAIRING_CODE_MAX_CHARACTERS: usize = 8 * 1024;
pub const PAIRING_INPUT_MAX_CHARACTERS: usize = 16 * 1024;
pub const PAIRING_ENDPOINT_MAX_CHARACTERS: usize = 2048;
pub const PAIRING_DEVICE_TOKEN_MAX_CHARACTERS: usize = 1024;
pub const PAIRING_PUBLIC_KEY_MAX_CHARACTERS: usize = 256;
pub const PAIRING_RELAY_URL_MAX_CHARACTERS: usize = 2048;
pub const MAX_INVITE_TTL_MS: u64 = 10 * 60 * 1000;
pub const INVITE_EXPIRY_CLOCK_SKEW_MS: u64 = 30 * 1000;

pub const RELAY_HEADER_LENGTH: usize = 13;
pub const RELAY_MAX_MESSAGE_SIZE: usize = 16 * 1024 * 1024;
pub const RELAY_FRAME_DECODER_MAX_RETAINED_BYTES: usize =
    RELAY_MAX_MESSAGE_SIZE + RELAY_HEADER_LENGTH + 1024 * 1024;
pub const RELAY_FRAME_DECODER_MAX_FRAMES_PER_CALL: usize = 4096;

pub const COMPRESSED_FRAME_KIND: u8 = 0x7a;
pub const COMPRESSED_FRAME_HEADER_BYTES: usize = 6;
pub const COMPRESSED_FRAME_MIN_BYTES: usize = 1024;
pub const REMOTE_RUNTIME_MAX_OUTBOUND_JSON_BYTES: usize = 16 * 1024 * 1024;
pub const REMOTE_RUNTIME_MAX_OUTBOUND_BINARY_FRAME_BYTES: usize = 16 * 1024 * 1024;

pub const MOBILE_E2EE_PROCESS_MAX_BUFFERED_BYTES: usize = 32 * 1024 * 1024;
pub const MOBILE_E2EE_PROCESS_MAX_QUEUED_BYTES: usize = 128 * 1024 * 1024;
pub const MOBILE_E2EE_PROCESS_MAX_QUEUED_FRAMES: usize = 16_384;
pub const MOBILE_E2EE_PROCESS_MAX_SOCKET_SOURCES: usize = 256;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RemotePairingEndpointKind {
    Loopback,
    Tailscale,
    Lan,
    Public,
    Custom,
}

fn is_tailnet_ipv4(hostname: &str) -> bool {
    let parts: Vec<&str> = hostname.split('.').collect();
    if parts.len() != 4 {
        return false;
    }
    let Ok(a) = parts[0].parse::<u8>() else {
        return false;
    };
    let Ok(b) = parts[1].parse::<u8>() else {
        return false;
    };
    if parts[2].parse::<u8>().is_err() || parts[3].parse::<u8>().is_err() {
        return false;
    }
    a == 100 && (64..=127).contains(&b)
}

fn is_private_ipv4(hostname: &str) -> bool {
    let parts: Vec<&str> = hostname.split('.').collect();
    if parts.len() != 4 {
        return false;
    }
    let Ok(a) = parts[0].parse::<u8>() else {
        return false;
    };
    let Ok(b) = parts[1].parse::<u8>() else {
        return false;
    };
    if parts[2].parse::<u8>().is_err() || parts[3].parse::<u8>().is_err() {
        return false;
    }
    a == 10 || (a == 172 && (16..=31).contains(&b)) || (a == 192 && b == 168)
}

fn is_private_ipv6(hostname: &str) -> bool {
    let Some(first) = hostname.split(':').next() else {
        return false;
    };
    let Ok(hextet) = u16::from_str_radix(first, 16) else {
        return false;
    };
    (hextet & 0xfe00) == 0xfc00 || (hextet & 0xffc0) == 0xfe80
}

fn get_embedded_ipv4(hostname: &str) -> Option<String> {
    let stripped = hostname.strip_prefix("::")?;
    let rest = stripped
        .strip_prefix("ffff:")
        .or_else(|| stripped.strip_prefix("FFFF:"))
        .unwrap_or(stripped);
    if rest.contains('.') {
        let parts: Vec<&str> = rest.split('.').collect();
        if parts.len() == 4 && parts.iter().all(|p| p.parse::<u8>().is_ok()) {
            return Some(rest.to_string());
        }
        return None;
    }
    let mut parts = rest.split(':');
    let p1 = parts.next()?;
    let p2 = parts.next()?;
    if parts.next().is_some() || p1.is_empty() || p1.len() > 4 || p2.is_empty() || p2.len() > 4 {
        return None;
    }
    let high = u16::from_str_radix(p1, 16).ok()?;
    let low = u16::from_str_radix(p2, 16).ok()?;
    Some(format!(
        "{}.{}.{}.{}",
        high >> 8,
        high & 0xff,
        low >> 8,
        low & 0xff
    ))
}

pub fn classify_remote_pairing_hostname(hostname: &str) -> RemotePairingEndpointKind {
    let normalized = hostname
        .to_ascii_lowercase()
        .trim_start_matches('[')
        .trim_end_matches(']')
        .trim_end_matches('.')
        .to_string();
    if let Some(embedded) = get_embedded_ipv4(&normalized) {
        return classify_remote_pairing_hostname(&embedded);
    }
    if matches!(
        normalized.as_str(),
        "localhost"
            | "localhost.localdomain"
            | "localhost6"
            | "localhost6.localdomain6"
            | "ip6-localhost"
            | "ip6-loopback"
            | "127.0.0.1"
            | "::1"
    ) || normalized.ends_with(".localhost")
        || normalized.starts_with("127.")
    {
        return RemotePairingEndpointKind::Loopback;
    }
    if is_tailnet_ipv4(&normalized) {
        return RemotePairingEndpointKind::Tailscale;
    }
    if is_private_ipv4(&normalized) || is_private_ipv6(&normalized) {
        return RemotePairingEndpointKind::Lan;
    }
    if normalized.contains('.') || normalized.contains(':') {
        RemotePairingEndpointKind::Public
    } else {
        RemotePairingEndpointKind::Custom
    }
}

fn is_base64url_len(s: &str, len: usize) -> bool {
    s.len() == len
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn is_canonical_https_origin(value: &str) -> bool {
    if value.is_empty() || value.len() > PAIRING_RELAY_URL_MAX_CHARACTERS {
        return false;
    }
    let Some(rest) = value.strip_prefix("https://") else {
        return false;
    };
    if rest.is_empty()
        || rest.contains('/')
        || rest.contains('?')
        || rest.contains('#')
        || rest.contains('@')
    {
        return false;
    }
    !rest.chars().any(char::is_whitespace)
}

fn is_canonical_32_byte_base64(value: &str) -> bool {
    decode_canonical_base64(value).is_some_and(|b| b.len() == 32)
}

pub fn normalize_pairing_base64(base64url: &str) -> Result<String, String> {
    if base64url.is_empty() || base64url.len() > PAIRING_CODE_MAX_CHARACTERS {
        return Err("Invalid pairing code".to_string());
    }
    let trimmed = base64url.trim_end_matches('=');
    let eq_count = base64url.len() - trimmed.len();
    if eq_count > 2
        || !trimmed
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'+' || b == b'/' || b == b'_' || b == b'-')
    {
        return Err("Invalid pairing code".to_string());
    }
    let mapped: String = trimmed
        .chars()
        .map(|c| match c {
            '-' => '+',
            '_' => '/',
            other => other,
        })
        .collect();
    if mapped.len() % 4 == 1 {
        return Err("Invalid pairing code".to_string());
    }
    let pad = (4 - (mapped.len() % 4)) % 4;
    Ok(format!("{mapped}{}", "=".repeat(pad)))
}

fn decode_base64_permissive(padded: &str) -> Result<Vec<u8>, String> {
    let val = |b: u8| -> Option<u8> {
        match b {
            b'A'..=b'Z' => Some(b - b'A'),
            b'a'..=b'z' => Some(b - b'a' + 26),
            b'0'..=b'9' => Some(b - b'0' + 52),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    };
    let bytes = padded.as_bytes();
    if !bytes.len().is_multiple_of(4) {
        return Err("Invalid pairing code".to_string());
    }
    let mut out = Vec::with_capacity((bytes.len() / 4) * 3);
    for chunk in bytes.as_chunks::<4>().0 {
        let a = val(chunk[0]).ok_or_else(|| "Invalid pairing code".to_string())?;
        let b = val(chunk[1]).ok_or_else(|| "Invalid pairing code".to_string())?;
        out.push((a << 2) | (b >> 4));
        if chunk[2] != b'=' {
            let c = val(chunk[2]).ok_or_else(|| "Invalid pairing code".to_string())?;
            out.push((b << 4) | (c >> 2));
            if chunk[3] != b'=' {
                let d = val(chunk[3]).ok_or_else(|| "Invalid pairing code".to_string())?;
                out.push((c << 6) | d);
            }
        }
    }
    Ok(out)
}

pub fn validate_pairing_offer(offer: &Value, now_ms: u64) -> Result<Value, String> {
    let obj = offer
        .as_object()
        .ok_or_else(|| "Pairing offer must be an object".to_string())?;
    if obj.get("v").and_then(|v| v.as_u64()) != Some(u64::from(PAIRING_OFFER_VERSION)) {
        return Err("Invalid pairing offer version".to_string());
    }
    let endpoint = obj
        .get("endpoint")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty() && s.len() <= PAIRING_ENDPOINT_MAX_CHARACTERS)
        .ok_or_else(|| "Invalid pairing offer endpoint".to_string())?;
    let device_token = obj
        .get("deviceToken")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty() && s.len() <= PAIRING_DEVICE_TOKEN_MAX_CHARACTERS)
        .ok_or_else(|| "Invalid pairing offer deviceToken".to_string())?;
    let public_key_b64 = obj
        .get("publicKeyB64")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty() && s.len() <= PAIRING_PUBLIC_KEY_MAX_CHARACTERS)
        .ok_or_else(|| "Invalid pairing offer publicKeyB64".to_string())?;

    let scope = match obj.get("scope") {
        None | Some(Value::Null) => None,
        Some(v) => {
            let s = v
                .as_str()
                .ok_or_else(|| "Invalid pairing scope".to_string())?;
            if s != "mobile" && s != "runtime" {
                return Err("Invalid pairing scope".to_string());
            }
            Some(s.to_string())
        }
    };

    if let Some(paired_device_id) = obj.get("pairedDeviceId")
        && !paired_device_id.is_null()
    {
        let s = paired_device_id
            .as_str()
            .filter(|s| !s.is_empty() && s.len() <= 128)
            .ok_or_else(|| "Invalid pairedDeviceId".to_string())?;
        let _ = s;
    }

    if let Some(relay_val) = obj.get("relay")
        && !relay_val.is_null()
    {
        if scope.as_deref() == Some("runtime") {
            return Err("Relay is invalid for runtime scope".to_string());
        }
        if !is_canonical_32_byte_base64(public_key_b64) {
            return Err("Relay offers require a canonical 32-byte public key".to_string());
        }
        let relay = relay_val
            .as_object()
            .ok_or_else(|| "Invalid relay offer".to_string())?;
        if relay.get("v").and_then(|v| v.as_u64()) != Some(1) {
            return Err("Invalid relay offer version".to_string());
        }
        let director_url = relay
            .get("directorUrl")
            .and_then(|v| v.as_str())
            .ok_or_else(|| "Missing relay directorUrl".to_string())?;
        let cell_url = relay
            .get("cellUrl")
            .and_then(|v| v.as_str())
            .ok_or_else(|| "Missing relay cellUrl".to_string())?;
        if !is_canonical_https_origin(director_url) || !is_canonical_https_origin(cell_url) {
            return Err("Expected canonical HTTPS origin".to_string());
        }
        if relay
            .get("assignmentEpoch")
            .and_then(|v| v.as_u64())
            .is_none()
        {
            return Err("Invalid relay assignmentEpoch".to_string());
        }
        let relay_host_id = relay
            .get("relayHostId")
            .and_then(|v| v.as_str())
            .ok_or_else(|| "Invalid relayHostId".to_string())?;
        if !is_base64url_len(relay_host_id, 16) {
            return Err("Invalid relayHostId".to_string());
        }
        let invite_token = relay
            .get("inviteToken")
            .and_then(|v| v.as_str())
            .ok_or_else(|| "Invalid inviteToken".to_string())?;
        if !is_base64url_len(invite_token, 43) {
            return Err("Invalid inviteToken".to_string());
        }
        if relay.get("e2eeFraming").and_then(|v| v.as_u64()) != Some(2) {
            return Err("Invalid relay e2eeFraming".to_string());
        }
        let invite_expires_at = relay
            .get("inviteExpiresAt")
            .and_then(|v| v.as_u64())
            .ok_or_else(|| "Invalid inviteExpiresAt".to_string())?;
        if invite_expires_at <= now_ms
            || invite_expires_at
                > now_ms.saturating_add(MAX_INVITE_TTL_MS + INVITE_EXPIRY_CLOCK_SKEW_MS)
        {
            return Err("Expected a future invite expiry no more than 10 minutes away".to_string());
        }
    }

    let _ = (endpoint, device_token);
    Ok(offer.clone())
}

pub fn encode_pairing_offer(offer: &Value, now_ms: u64) -> Result<String, String> {
    let validated = validate_pairing_offer(offer, now_ms)?;
    let json = serde_json::to_string(&validated).map_err(|e| e.to_string())?;
    let b64 = encode_base64(json.as_bytes())
        .replace('+', "-")
        .replace('/', "_")
        .trim_end_matches('=')
        .to_string();
    if b64.len() > PAIRING_CODE_MAX_CHARACTERS {
        return Err("Pairing offer exceeds safe size".to_string());
    }
    Ok(format!("tavro://pair?code={b64}"))
}

fn extract_pairing_code_from_url(input: &str) -> Option<String> {
    let url = url::Url::parse(input).ok()?;
    if url.scheme() != "tavro"
        || url.host_str() != Some("pair")
        || !matches!(url.path(), "" | "/")
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
    {
        return None;
    }
    url.query_pairs()
        .find(|(key, _)| key == "code")
        .map(|(_, value)| value.into_owned())
        .filter(|code| !code.is_empty())
        .or_else(|| url.fragment().filter(|s| !s.is_empty()).map(str::to_owned))
}

pub fn parse_pairing_code(input: &str, now_ms: u64) -> Option<Value> {
    if input.len() > PAIRING_INPUT_MAX_CHARACTERS {
        return None;
    }
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return None;
    }
    let code = if trimmed.to_ascii_lowercase().starts_with("tavro://") {
        extract_pairing_code_from_url(trimmed)?
    } else {
        trimmed.to_string()
    };
    let padded = normalize_pairing_base64(&code).ok()?;
    let decoded = decode_base64_permissive(&padded).ok()?;
    let json_str = String::from_utf8(decoded).ok()?;
    let parsed: Value = serde_json::from_str(&json_str).ok()?;
    validate_pairing_offer(&parsed, now_ms).ok()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "ok")]
pub enum ParseHostAccessLinkResult {
    #[serde(rename = "true")]
    Ok {
        pairing: Value,
        #[serde(rename = "displayEndpoint")]
        display_endpoint: String,
        #[serde(rename = "endpointKind")]
        endpoint_kind: RemotePairingEndpointKind,
    },
    #[serde(rename = "false")]
    Err { kind: String, message: String },
}

fn parse_ws_endpoint(endpoint: &str) -> Result<(String, String, Option<u16>), &'static str> {
    let url = url::Url::parse(endpoint).map_err(|_| "invalid")?;
    if !matches!(url.scheme(), "ws" | "wss") || url.fragment().is_some() {
        return Err("unsupported");
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("invalid");
    }
    let hostname = url.host_str().ok_or("invalid")?;
    let display = &url[url::Position::BeforeHost..url::Position::AfterPort];
    Ok((display.to_string(), hostname.to_string(), url.port()))
}

pub fn parse_host_access_link(input: &str, now_ms: u64) -> Value {
    let Some(pairing) = parse_pairing_code(input, now_ms) else {
        return json!({
            "ok": false,
            "kind": "invalid-input",
            "message": "Enter a Tavro access link or bare pairing code."
        });
    };
    if pairing.get("scope").and_then(|v| v.as_str()) == Some("mobile") {
        return json!({
            "ok": false,
            "kind": "mobile-only",
            "message": "This link grants mobile-only access. Generate a link for another Tavro client."
        });
    }
    let endpoint_str = pairing
        .get("endpoint")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let (display_endpoint, hostname, port_opt) = match parse_ws_endpoint(endpoint_str) {
        Ok(parts) => parts,
        Err("unsupported") => {
            return json!({
                "ok": false,
                "kind": "unsupported-destination",
                "message": "This access link contains an unsupported destination."
            });
        }
        Err(_) => {
            return json!({
                "ok": false,
                "kind": "invalid-destination",
                "message": "This access link contains an invalid destination."
            });
        }
    };
    let normalized_host = hostname
        .to_ascii_lowercase()
        .trim_start_matches('[')
        .trim_end_matches(']')
        .to_string();
    if normalized_host == "0.0.0.0"
        || normalized_host == "::"
        || get_embedded_ipv4(&normalized_host).as_deref() == Some("0.0.0.0")
        || port_opt == Some(0)
    {
        return json!({
            "ok": false,
            "kind": "non-connectable-destination",
            "message": "This access link contains a non-connectable destination."
        });
    }
    let endpoint_kind = classify_remote_pairing_hostname(&hostname);
    json!({
        "ok": true,
        "value": {
            "pairing": pairing,
            "displayEndpoint": display_endpoint,
            "endpointKind": endpoint_kind
        }
    })
}

pub fn verify_remote_pairing_runtime_status(
    value: &Value,
    client_protocol_version: u64,
    min_compatible_server_version: u64,
) -> Value {
    let Some(status) = value.as_object() else {
        return json!({
            "ok": false,
            "kind": "connection-interrupted",
            "message": "The remote host returned an invalid status response."
        });
    };
    if status.get("deviceScope").and_then(|v| v.as_str()) == Some("mobile") {
        return json!({
            "ok": false,
            "kind": "access-link-invalid",
            "message": "This link grants mobile-only access. Generate a link for another Tavro client."
        });
    }
    let is_safe_count = |v: &Value| v.as_u64().is_some_and(|n| n <= 9_007_199_254_740_991);
    let version_keys = [
        "runtimeProtocolVersion",
        "protocolVersion",
        "minCompatibleRuntimeClientVersion",
        "minCompatibleMobileVersion",
    ];
    for key in version_keys {
        if let Some(v) = status.get(key)
            && !is_safe_count(v)
        {
            return json!({
                "ok": false,
                "kind": "connection-interrupted",
                "message": "The remote host returned an invalid protocol version."
            });
        }
    }
    let server_version = status
        .get("runtimeProtocolVersion")
        .and_then(|v| v.as_u64())
        .or_else(|| status.get("protocolVersion").and_then(|v| v.as_u64()));
    let server_min_client = status
        .get("minCompatibleRuntimeClientVersion")
        .and_then(|v| v.as_u64())
        .or_else(|| {
            status
                .get("minCompatibleMobileVersion")
                .and_then(|v| v.as_u64())
        });

    if let Some(smc) = server_min_client
        && client_protocol_version < smc
    {
        return json!({
            "ok": false,
            "kind": "protocol-incompatible",
            "message": "Update this Tavro client before adding the remote host."
        });
    }

    if server_version.unwrap_or(0) < min_compatible_server_version {
        return json!({
            "ok": false,
            "kind": "protocol-incompatible",
            "message": "Update Tavro on the remote host before adding it."
        });
    }
    let runtime_id_ok = status
        .get("runtimeId")
        .and_then(|v| v.as_str())
        .is_some_and(|s| !s.is_empty());
    let epoch_ok = status.get("rendererGraphEpoch").is_some_and(is_safe_count);
    let graph_status_ok = status
        .get("graphStatus")
        .and_then(|v| v.as_str())
        .is_some_and(|s| matches!(s, "ready" | "reloading" | "unavailable"));
    let auth_win_ok = status
        .get("authoritativeWindowId")
        .is_some_and(|v| v.is_null() || is_safe_count(v));
    let tabs_ok = status.get("liveTabCount").is_some_and(is_safe_count);
    let leaves_ok = status.get("liveLeafCount").is_some_and(is_safe_count);
    let scope_ok = status
        .get("deviceScope")
        .is_none_or(|v| v.as_str().is_some_and(|s| s == "mobile" || s == "runtime"));
    let caps_ok = status.get("capabilities").is_none_or(|v| {
        v.as_array()
            .is_some_and(|arr| arr.iter().all(|item| item.is_string()))
    });

    if !(runtime_id_ok
        && epoch_ok
        && graph_status_ok
        && auth_win_ok
        && tabs_ok
        && leaves_ok
        && scope_ok
        && caps_ok)
    {
        return json!({
            "ok": false,
            "kind": "connection-interrupted",
            "message": "The remote host returned an invalid status response."
        });
    }

    json!({
        "ok": true,
        "runtimeStatus": value
    })
}

// --- Relay Phone Protocol Validation ---

pub fn validate_relay_phone_hello(value: &Value) -> bool {
    let Some(obj) = value.as_object() else {
        return false;
    };
    if obj.get("type").and_then(|v| v.as_str()) != Some("relay-hello") {
        return false;
    }
    let Some(ok) = obj.get("ok").and_then(|v| v.as_bool()) else {
        return false;
    };
    if !ok {
        return obj.len() == 3
            && obj
                .get("code")
                .and_then(|v| v.as_u64())
                .is_some_and(|c| (4000..=4999).contains(&c));
    }
    match obj.get("credentialKind").and_then(|v| v.as_str()) {
        Some("invite") => {
            obj.len() == 4 && obj.get("leaseExpiresAt").and_then(|v| v.as_u64()).is_some()
        }
        Some("resume") => {
            let has_grace = obj.contains_key("graceExpiresAt");
            let expected_len = if has_grace { 8 } else { 7 };
            obj.len() == expected_len
                && obj.get("leaseExpiresAt").and_then(|v| v.as_u64()).is_some()
                && obj
                    .get("acceptedCredentialVersion")
                    .and_then(|v| v.as_u64())
                    .is_some_and(|v| v > 0)
                && obj
                    .get("acceptedAs")
                    .and_then(|v| v.as_str())
                    .is_some_and(|s| s == "current" || s == "grace")
                && obj
                    .get("resumeExpiresAt")
                    .and_then(|v| v.as_u64())
                    .is_some()
                && (!has_grace || obj.get("graceExpiresAt").and_then(|v| v.as_u64()).is_some())
        }
        _ => false,
    }
}

pub fn validate_relay_moved(value: &Value) -> bool {
    let Some(obj) = value.as_object() else {
        return false;
    };
    obj.len() == 4
        && obj.get("type").and_then(|v| v.as_str()) == Some("relay-moved")
        && obj.get("v").and_then(|v| v.as_u64()) == Some(1)
        && obj
            .get("cellUrl")
            .and_then(|v| v.as_str())
            .is_some_and(is_canonical_https_origin)
        && obj
            .get("assignmentEpoch")
            .and_then(|v| v.as_u64())
            .is_some()
}

// --- Compressed Frame Header Codec ---

pub fn encode_compressed_frame_header(
    payload_kind: &str,
    inflated_byte_length: u32,
) -> Option<[u8; 6]> {
    let kind_byte = match payload_kind {
        "text" => 1u8,
        "binary" => 2u8,
        _ => return None,
    };
    let mut header = [0u8; COMPRESSED_FRAME_HEADER_BYTES];
    header[0] = COMPRESSED_FRAME_KIND;
    header[1] = kind_byte;
    header[2..6].copy_from_slice(&inflated_byte_length.to_le_bytes());
    Some(header)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParsedCompressedFrameHeader {
    pub payload_kind: String,
    pub inflated_byte_length: u32,
    pub within_limit: bool,
}

pub fn read_compressed_frame_header(frame: &[u8]) -> Option<ParsedCompressedFrameHeader> {
    if frame.len() < COMPRESSED_FRAME_HEADER_BYTES || frame[0] != COMPRESSED_FRAME_KIND {
        return None;
    }
    let (payload_kind, max_bytes) = match frame[1] {
        1 => ("text", REMOTE_RUNTIME_MAX_OUTBOUND_JSON_BYTES),
        2 => ("binary", REMOTE_RUNTIME_MAX_OUTBOUND_BINARY_FRAME_BYTES),
        _ => return None,
    };
    let inflated_byte_length = u32::from_le_bytes([frame[2], frame[3], frame[4], frame[5]]);
    Some(ParsedCompressedFrameHeader {
        payload_kind: payload_kind.to_string(),
        inflated_byte_length,
        within_limit: (inflated_byte_length as usize) <= max_bytes,
    })
}

// --- Bounded Relay Frame Decoder State Machine ---

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelayDecodedFrame {
    pub frame_type: u8,
    pub id: u32,
    pub ack: u32,
    pub payload_b64: String,
}

#[derive(Debug, Clone, Default)]
pub struct RelayFrameDecoderState {
    buffer: Vec<u8>,
    oversized_remaining: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelayDecoderFeedResult {
    pub frames: Vec<RelayDecodedFrame>,
    pub errors: Vec<String>,
    pub retained_bytes: usize,
}

impl RelayFrameDecoderState {
    pub fn feed(&mut self, chunk: &[u8]) -> RelayDecoderFeedResult {
        let retained = self.buffer.len().saturating_add(chunk.len());
        if retained > RELAY_FRAME_DECODER_MAX_RETAINED_BYTES {
            self.reset();
            return RelayDecoderFeedResult {
                frames: Vec::new(),
                errors: vec![format!(
                    "Frame decoder retained-input limit exceeded: {retained}"
                )],
                retained_bytes: 0,
            };
        }
        self.buffer.extend_from_slice(chunk);
        let mut frames = Vec::new();
        let mut errors = Vec::new();

        while frames.len() < RELAY_FRAME_DECODER_MAX_FRAMES_PER_CALL {
            if self.oversized_remaining > 0 {
                if self.buffer.is_empty() {
                    break;
                }
                let drop_len = self.oversized_remaining.min(self.buffer.len());
                self.buffer.drain(..drop_len);
                self.oversized_remaining -= drop_len;
                continue;
            }
            if self.buffer.len() < RELAY_HEADER_LENGTH {
                break;
            }
            let length = u32::from_be_bytes([
                self.buffer[9],
                self.buffer[10],
                self.buffer[11],
                self.buffer[12],
            ]) as usize;
            if length > RELAY_MAX_MESSAGE_SIZE {
                self.buffer.drain(..RELAY_HEADER_LENGTH);
                self.oversized_remaining = length;
                errors.push(format!(
                    "Frame payload too large: {length} bytes — discarded"
                ));
                continue;
            }
            let total_len = RELAY_HEADER_LENGTH + length;
            if self.buffer.len() < total_len {
                break;
            }
            let framed: Vec<u8> = self.buffer.drain(..total_len).collect();
            let id = u32::from_be_bytes([framed[1], framed[2], framed[3], framed[4]]);
            let ack = u32::from_be_bytes([framed[5], framed[6], framed[7], framed[8]]);
            frames.push(RelayDecodedFrame {
                frame_type: framed[0],
                id,
                ack,
                payload_b64: encode_base64(&framed[RELAY_HEADER_LENGTH..total_len]),
            });
        }

        RelayDecoderFeedResult {
            frames,
            errors,
            retained_bytes: self.buffer.len(),
        }
    }

    pub fn reset(&mut self) {
        self.buffer.clear();
        self.oversized_remaining = 0;
    }
}

// --- Mobile E2EE Outbound Memory Budget ---

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileE2EEOutboundBudgetState {
    pub max_buffered_bytes: usize,
    pub max_queued_bytes: usize,
    pub max_queued_frames: usize,
    pub max_socket_sources: usize,
    pub queued_bytes: usize,
    pub queued_frames: usize,
    pub socket_buffered: BTreeMap<String, usize>,
}

impl Default for MobileE2EEOutboundBudgetState {
    fn default() -> Self {
        Self {
            max_buffered_bytes: MOBILE_E2EE_PROCESS_MAX_BUFFERED_BYTES,
            max_queued_bytes: MOBILE_E2EE_PROCESS_MAX_QUEUED_BYTES,
            max_queued_frames: MOBILE_E2EE_PROCESS_MAX_QUEUED_FRAMES,
            max_socket_sources: MOBILE_E2EE_PROCESS_MAX_SOCKET_SOURCES,
            queued_bytes: 0,
            queued_frames: 0,
            socket_buffered: BTreeMap::new(),
        }
    }
}

impl MobileE2EEOutboundBudgetState {
    pub fn claim_queued_bytes(&mut self, bytes: usize) -> bool {
        if self.queued_frames >= self.max_queued_frames
            || self.queued_bytes.saturating_add(bytes) > self.max_queued_bytes
        {
            return false;
        }
        self.queued_bytes += bytes;
        self.queued_frames += 1;
        true
    }

    pub fn release_queued_bytes(&mut self, bytes: usize) {
        self.queued_bytes = self.queued_bytes.saturating_sub(bytes);
        self.queued_frames = self.queued_frames.saturating_sub(1);
    }

    pub fn total_buffered_bytes(&self) -> usize {
        self.socket_buffered
            .values()
            .fold(0usize, |acc, &v| acc.saturating_add(v))
    }

    pub fn can_send(&self, bytes: usize) -> bool {
        bytes
            <= self
                .max_buffered_bytes
                .saturating_sub(self.total_buffered_bytes())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_loopback_tailscale_lan_and_public_hostnames() {
        assert_eq!(
            classify_remote_pairing_hostname("127.0.0.1"),
            RemotePairingEndpointKind::Loopback
        );
        assert_eq!(
            classify_remote_pairing_hostname("[::ffff:127.0.0.1]"),
            RemotePairingEndpointKind::Loopback
        );
        assert_eq!(
            classify_remote_pairing_hostname("100.100.100.100"),
            RemotePairingEndpointKind::Tailscale
        );
        assert_eq!(
            classify_remote_pairing_hostname("192.168.1.42"),
            RemotePairingEndpointKind::Lan
        );
        assert_eq!(
            classify_remote_pairing_hostname("relay.tavro.dev"),
            RemotePairingEndpointKind::Public
        );
    }

    #[test]
    fn pairing_offer_roundtrip_and_access_link_validation() {
        let now = 1_700_000_000_000u64;
        let pub_b64 = encode_base64(&[7u8; 32]);
        let offer = json!({
            "v": 2,
            "endpoint": "wss://100.88.1.5:8443/ws",
            "deviceToken": "tok-abc-123",
            "publicKeyB64": pub_b64,
            "scope": "runtime"
        });
        let url = encode_pairing_offer(&offer, now).expect("encode pairing offer");
        assert!(url.starts_with("tavro://pair?code="));
        let parsed_link = parse_host_access_link(&url, now);
        assert_eq!(parsed_link["ok"], true);
        assert_eq!(parsed_link["value"]["endpointKind"], "tailscale");

        let mobile_only = json!({
            "v": 2,
            "endpoint": "ws://127.0.0.1:9000",
            "deviceToken": "tok-mobile",
            "publicKeyB64": pub_b64,
            "scope": "mobile"
        });
        let mobile_url = encode_pairing_offer(&mobile_only, now).unwrap();
        let mobile_res = parse_host_access_link(&mobile_url, now);
        assert_eq!(mobile_res["ok"], false);
        assert_eq!(mobile_res["kind"], "mobile-only");
    }

    #[test]
    fn host_access_uses_the_socket_url_for_display_and_classification() {
        let parse = |endpoint: &str| {
            let link = encode_pairing_offer(
                &json!({
                    "v": 2, "scope": "runtime", "endpoint": endpoint,
                    "deviceToken": "fixture", "publicKeyB64": encode_base64(&[7; 32])
                }),
                0,
            )
            .unwrap();
            parse_host_access_link(&link, 0)
        };
        let local = parse("ws://[0:0:0:0:0:0:0:1]:80/ws");
        assert_eq!(local["value"]["endpointKind"], "loopback");
        assert_eq!(local["value"]["displayEndpoint"], "[::1]");
        assert_eq!(
            parse("ws://[::]:9000")["kind"],
            "non-connectable-destination"
        );
        assert_eq!(parse("ws://bad host")["kind"], "invalid-destination");
        assert_eq!(parse("wss://user@server")["kind"], "invalid-destination");
    }

    #[test]
    fn runtime_versions_and_counts_match_client_compatibility_rules() {
        let mut status = json!({
            "runtimeId": "fixture", "rendererGraphEpoch": 0, "graphStatus": "ready",
            "authoritativeWindowId": null, "liveTabCount": 0, "liveLeafCount": 0
        });
        let check = |value: &Value| verify_remote_pairing_runtime_status(value, 3, 2);
        assert_eq!(check(&status)["kind"], "protocol-incompatible");
        status["protocolVersion"] = json!(2);
        assert_eq!(check(&status)["ok"], true);
        status["runtimeProtocolVersion"] = Value::Null;
        assert_eq!(check(&status)["kind"], "connection-interrupted");
        status["runtimeProtocolVersion"] = json!(3);
        status["liveTabCount"] = json!(9_007_199_254_740_992u64);
        assert_eq!(check(&status)["kind"], "connection-interrupted");
    }

    #[test]
    fn relay_phone_hello_and_moved_validation() {
        assert!(validate_relay_phone_hello(&json!({
            "type": "relay-hello",
            "ok": true,
            "credentialKind": "invite",
            "leaseExpiresAt": 1700000001000u64
        })));
        assert!(!validate_relay_phone_hello(&json!({
            "type": "relay-hello",
            "ok": false,
            "code": 200
        })));
        assert!(validate_relay_moved(&json!({
            "type": "relay-moved",
            "v": 1,
            "cellUrl": "https://cell-1.tavro.dev",
            "assignmentEpoch": 3
        })));
        assert!(!validate_relay_moved(&json!({
            "type": "relay-moved",
            "v": 1,
            "cellUrl": "http://insecure.tavro.dev",
            "assignmentEpoch": 3
        })));
    }

    #[test]
    fn relay_frame_decoder_handles_oversized_resync_and_compressed_header() {
        let mut dec = RelayFrameDecoderState::default();
        let mut bad_header = [0u8; 13];
        bad_header[0] = 1;
        bad_header[9..13].copy_from_slice(&((RELAY_MAX_MESSAGE_SIZE + 10) as u32).to_be_bytes());
        let res1 = dec.feed(&bad_header);
        assert_eq!(res1.errors.len(), 1);
        assert!(res1.frames.is_empty());

        // Feed remaining oversized bytes + a valid 2-byte frame
        let mut rest = vec![0xaa; RELAY_MAX_MESSAGE_SIZE + 10];
        let mut good = vec![1u8, 0, 0, 0, 7, 0, 0, 0, 2, 0, 0, 0, 2, b'o', b'k'];
        rest.append(&mut good);
        let res2 = dec.feed(&rest);
        assert!(res2.errors.is_empty());
        assert_eq!(res2.frames.len(), 1);
        assert_eq!(res2.frames[0].id, 7);
        assert_eq!(res2.frames[0].ack, 2);

        let hdr = encode_compressed_frame_header("text", 2048).unwrap();
        let parsed = read_compressed_frame_header(&hdr).unwrap();
        assert_eq!(parsed.payload_kind, "text");
        assert_eq!(parsed.inflated_byte_length, 2048);
        assert!(parsed.within_limit);
    }
}
