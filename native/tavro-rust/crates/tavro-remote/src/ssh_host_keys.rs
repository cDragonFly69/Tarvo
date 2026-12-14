//! OpenSSH `known_hosts` parsing, matching, SHA-256 fingerprinting,
//! server host-key algorithm ordering, and host-key trust decision policy.
//!
//! Matches `ssh-known-hosts.ts`, `ssh-host-key-verifier.ts`, and
//! `ssh-host-key-decision.ts` with OpenSSH 10.2p1 semantics.

use crate::text::{is_js_whitespace, js_trim};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashSet;

pub const MAX_KNOWN_HOSTS_BYTES: usize = 16 * 1024 * 1024;
pub const MAX_KNOWN_HOSTS_ENTRIES: usize = 65_536;
pub const MAX_KEY_TYPE_BYTES: usize = 64;
const HASH_MAGIC: &str = "|1|";
const SHA1_DIGEST_BYTES: usize = 20;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum KnownHostsOutcome {
    Match,
    Mismatch,
    Revoked,
    CaOnly,
    UnknownTypeKnownHost,
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum KnownHostsMarker {
    Revoked,
    CertAuthority,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HashedHostPattern {
    pub salt_base64: String,
    pub hash_base64: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KnownHostsEntry {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub marker: Option<KnownHostsMarker>,
    pub patterns: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hashed: Option<HashedHostPattern>,
    pub negations: Vec<String>,
    pub key_type: String,
    pub key_base64: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KnownHostsQuery {
    pub host: String,
    pub port: u16,
    pub key_type: String,
    pub key_base64: String,
    #[serde(default)]
    pub is_host_key_alias: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum StoreTrustOutcome {
    Match,
    Mismatch,
    UnknownTypeKnownHost,
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum HostKeyPolicy {
    Standard,
    Ephemeral,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum HostKeyAction {
    Accept,
    AcceptAndRemember,
    Reject,
    Prompt,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum DisagreeingSource {
    TavroStore,
    KnownHosts,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostKeyDecision {
    pub action: HostKeyAction,
    pub outcome: KnownHostsOutcome,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub disagreeing_source: Option<DisagreeingSource>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostKeyDecisionInput {
    pub known_hosts_outcome: KnownHostsOutcome,
    pub store_outcome: StoreTrustOutcome,
    pub strict_host_key_checking: String,
    pub policy: HostKeyPolicy,
    pub site_config_suppressed: bool,
    pub known_hosts_unreadable: bool,
    pub display_host: String,
    pub port: u16,
    #[serde(default)]
    pub host_key_store_file: Option<String>,
}

/// Encodes bytes using standard RFC 4648 Base64 with `=` padding.
pub fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    let mut i = 0;
    while i + 3 <= input.len() {
        let n = ((input[i] as u32) << 16) | ((input[i + 1] as u32) << 8) | (input[i + 2] as u32);
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        out.push(TABLE[((n >> 6) & 63) as usize] as char);
        out.push(TABLE[(n & 63) as usize] as char);
        i += 3;
    }
    let rem = input.len() - i;
    if rem == 1 {
        let n = (input[i] as u32) << 16;
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        out.push('=');
        out.push('=');
    } else if rem == 2 {
        let n = ((input[i] as u32) << 16) | ((input[i + 1] as u32) << 8);
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        out.push(TABLE[((n >> 6) & 63) as usize] as char);
        out.push('=');
    }
    out
}

/// Strict canonical RFC 4648 Base64 decoder: rejects empty strings, non-canonical
/// padding, invalid characters, and non-zero unused trailing bits.
pub fn decode_canonical_base64(raw: &str) -> Option<Vec<u8>> {
    let bytes = raw.as_bytes();
    if bytes.is_empty() || !bytes.len().is_multiple_of(4) {
        return None;
    }
    let mut out = Vec::with_capacity((bytes.len() / 4) * 3);
    let (chunks, _) = bytes.as_chunks::<4>();
    let num_chunks = chunks.len();
    for (idx, chunk) in chunks.iter().enumerate() {
        let is_last = idx + 1 == num_chunks;
        let a = b64_val(chunk[0])?;
        let b = b64_val(chunk[1])?;
        if chunk[2] == b'=' {
            if !is_last || chunk[3] != b'=' {
                return None;
            }
            if (b & 0x0F) != 0 {
                return None;
            }
            out.push((a << 2) | (b >> 4));
        } else if chunk[3] == b'=' {
            if !is_last {
                return None;
            }
            let c = b64_val(chunk[2])?;
            if (c & 0x03) != 0 {
                return None;
            }
            out.push((a << 2) | (b >> 4));
            out.push((b << 4) | (c >> 2));
        } else {
            let c = b64_val(chunk[2])?;
            let d = b64_val(chunk[3])?;
            out.push((a << 2) | (b >> 4));
            out.push((b << 4) | (c >> 2));
            out.push((c << 6) | d);
        }
    }
    if out.is_empty() { None } else { Some(out) }
}

fn b64_val(b: u8) -> Option<u8> {
    match b {
        b'A'..=b'Z' => Some(b - b'A'),
        b'a'..=b'z' => Some(b - b'a' + 26),
        b'0'..=b'9' => Some(b - b'0' + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}

/// Reads the SSH wire-format algorithm string from a host-key blob.
pub fn read_host_key_type(key: &[u8]) -> Option<String> {
    if key.len() < 4 {
        return None;
    }
    let length = u32::from_be_bytes([key[0], key[1], key[2], key[3]]) as usize;
    if length == 0 || length > MAX_KEY_TYPE_BYTES || 4 + length > key.len() {
        return None;
    }
    Some(String::from_utf8_lossy(&key[4..4 + length]).into_owned())
}

/// Validates that the entire blob consists solely of length-prefixed SSH wire fields.
pub fn is_well_formed_host_key_blob(key: &[u8]) -> bool {
    let mut offset = 0usize;
    while offset < key.len() {
        if offset + 4 > key.len() {
            return false;
        }
        let field_len = u32::from_be_bytes([
            key[offset],
            key[offset + 1],
            key[offset + 2],
            key[offset + 3],
        ]) as usize;
        offset += 4;
        if field_len > key.len() - offset {
            return false;
        }
        offset += field_len;
    }
    offset == key.len()
}

/// Formats a base64 SHA-256 digest as `SHA256:...` with trailing `=` stripped.
pub fn format_host_key_fingerprint(sha256_base64: &str) -> String {
    format!("SHA256:{}", sha256_base64.trim_end_matches('='))
}

/// Computes the OpenSSH `SHA256:...` fingerprint of a raw host-key blob.
pub fn host_key_fingerprint_of(key: &[u8]) -> String {
    let digest = Sha256::digest(key);
    format_host_key_fingerprint(&encode_base64(&digest))
}

fn parse_hashed_patterns(field: &str) -> Option<HashedHostPattern> {
    let parts: Vec<&str> = field.split('|').collect();
    if parts.len() != 4 || !parts[0].is_empty() || parts[1] != "1" {
        return None;
    }
    let salt = decode_canonical_base64(parts[2])?;
    let hash = decode_canonical_base64(parts[3])?;
    if salt.len() != SHA1_DIGEST_BYTES || hash.len() != SHA1_DIGEST_BYTES {
        return None;
    }
    Some(HashedHostPattern {
        salt_base64: parts[2].to_string(),
        hash_base64: parts[3].to_string(),
    })
}

/// Parses one `known_hosts` line. Returns `None` for blank lines, comments, and malformed entries.
pub fn parse_known_hosts_line(line: &str) -> Option<KnownHostsEntry> {
    let trimmed = js_trim(line);
    if trimmed.is_empty() || trimmed.starts_with('#') {
        return None;
    }

    let fields: Vec<&str> = trimmed.split(is_js_whitespace).filter(|s| !s.is_empty()).collect();
    let mut index = 0usize;
    let mut marker = None;
    if let Some(first) = fields.first()
        && first.starts_with('@')
    {
        marker = match *first {
            "@revoked" => Some(KnownHostsMarker::Revoked),
            "@cert-authority" => Some(KnownHostsMarker::CertAuthority),
            _ => return None,
        };
        index += 1;
    }

    let host_field = *fields.get(index)?;
    let key_type = *fields.get(index + 1)?;
    let key_base64 = *fields.get(index + 2)?;

    let key = decode_canonical_base64(key_base64)?;
    if read_host_key_type(&key).as_deref() != Some(key_type) || !is_well_formed_host_key_blob(&key) {
        return None;
    }

    if host_field.starts_with(HASH_MAGIC) {
        let hashed = parse_hashed_patterns(host_field)?;
        return Some(KnownHostsEntry {
            marker,
            patterns: Vec::new(),
            hashed: Some(hashed),
            negations: Vec::new(),
            key_type: key_type.to_string(),
            key_base64: key_base64.to_string(),
        });
    }

    let mut patterns = Vec::new();
    let mut negations = Vec::new();
    for raw in host_field.split(',') {
        let pattern = js_trim(raw).to_lowercase();
        if pattern.is_empty() {
            continue;
        }
        if let Some(neg) = pattern.strip_prefix('!') {
            negations.push(neg.to_string());
        } else {
            patterns.push(pattern);
        }
    }
    if patterns.is_empty() && negations.is_empty() {
        return None;
    }

    Some(KnownHostsEntry {
        marker,
        patterns,
        hashed: None,
        negations,
        key_type: key_type.to_string(),
        key_base64: key_base64.to_string(),
    })
}

/// Parses a bounded `known_hosts` file body into entries.
pub fn parse_known_hosts(contents: &str) -> Result<Vec<KnownHostsEntry>, String> {
    if contents.len() > MAX_KNOWN_HOSTS_BYTES {
        return Err(format!(
            "known_hosts content length {} exceeds limit {MAX_KNOWN_HOSTS_BYTES}",
            contents.len()
        ));
    }
    let mut entries = Vec::new();
    for line in contents.split('\n') {
        let line = line.strip_suffix('\r').unwrap_or(line);
        if let Some(entry) = parse_known_hosts_line(line) {
            if entries.len() >= MAX_KNOWN_HOSTS_ENTRIES {
                return Err(format!(
                    "known_hosts entry count exceeds limit {MAX_KNOWN_HOSTS_ENTRIES}"
                ));
            }
            entries.push(entry);
        }
    }
    Ok(entries)
}

pub fn host_candidate_passes(host: &str, port: u16, is_host_key_alias: bool) -> Vec<Vec<String>> {
    let lower = host.to_lowercase();
    if port == 22 || is_host_key_alias {
        vec![vec![lower]]
    } else {
        vec![vec![format!("[{lower}]:{port}")], vec![lower]]
    }
}

fn known_host_pattern_matches(pattern: &str, candidate: &str) -> bool {
    if !pattern.contains('*') && !pattern.contains('?') {
        return pattern == candidate;
    }
    let p: Vec<char> = pattern.chars().collect();
    let c: Vec<char> = candidate.chars().collect();
    let mut pi = 0usize;
    let mut ci = 0usize;
    let mut star_pi: Option<usize> = None;
    let mut star_ci = 0usize;

    while ci < c.len() {
        if pi < p.len() {
            if p[pi] == '*' {
                star_pi = Some(pi);
                star_ci = ci;
                pi += 1;
                continue;
            }
            if p[pi] == '?' || p[pi] == c[ci] {
                pi += 1;
                ci += 1;
                continue;
            }
        }
        if let Some(sp) = star_pi {
            pi = sp + 1;
            star_ci += 1;
            ci = star_ci;
        } else {
            return false;
        }
    }
    while pi < p.len() && p[pi] == '*' {
        pi += 1;
    }
    pi == p.len()
}

fn entry_matches_candidate(entry: &KnownHostsEntry, candidate: &str) -> bool {
    if let Some(hashed) = &entry.hashed {
        let Some(salt) = decode_canonical_base64(&hashed.salt_base64) else {
            return false;
        };
        let Some(expected_hash) = decode_canonical_base64(&hashed.hash_base64) else {
            return false;
        };
        if expected_hash.len() != SHA1_DIGEST_BYTES {
            return false;
        }
        let digest = hmac_sha1(&salt, candidate.as_bytes());
        return ct_eq(&digest, &expected_hash);
    }
    if entry
        .negations
        .iter()
        .any(|pat| known_host_pattern_matches(pat, candidate))
    {
        return false;
    }
    entry
        .patterns
        .iter()
        .any(|pat| known_host_pattern_matches(pat, candidate))
}

fn entry_key_bytes(entry: &KnownHostsEntry) -> Option<Vec<u8>> {
    decode_canonical_base64(&entry.key_base64)
}

/// Evaluates `known_hosts` entries against a query with OpenSSH 10.2p1 precedence.
pub fn match_known_hosts(entries: &[KnownHostsEntry], query: &KnownHostsQuery) -> KnownHostsOutcome {
    let Some(query_key) = decode_canonical_base64(&query.key_base64) else {
        return KnownHostsOutcome::Unknown;
    };
    let passes = host_candidate_passes(&query.host, query.port, query.is_host_key_alias);

    // Revocation resolves first across every pass, independent of line order.
    for candidates in &passes {
        for entry in entries {
            if entry.marker == Some(KnownHostsMarker::Revoked)
                && candidates.iter().any(|c| entry_matches_candidate(entry, c))
                && entry_key_bytes(entry).as_deref() == Some(query_key.as_slice())
            {
                return KnownHostsOutcome::Revoked;
            }
        }
    }

    let mut saw_cert_authority = false;

    for (pass_index, candidates) in passes.iter().enumerate() {
        let mut saw_same_type_for_host = false;
        let mut saw_plain_entry_for_host = false;

        for entry in entries {
            if entry.marker == Some(KnownHostsMarker::Revoked)
                || !candidates.iter().any(|c| entry_matches_candidate(entry, c))
            {
                continue;
            }
            if entry.marker == Some(KnownHostsMarker::CertAuthority) {
                saw_cert_authority = true;
                continue;
            }
            if entry_key_bytes(entry).as_deref() == Some(query_key.as_slice()) {
                return KnownHostsOutcome::Match;
            }
            saw_plain_entry_for_host = true;
            if entry.key_type == query.key_type {
                saw_same_type_for_host = true;
            }
        }

        if pass_index == 0 && saw_plain_entry_for_host {
            return if saw_same_type_for_host {
                KnownHostsOutcome::Mismatch
            } else {
                KnownHostsOutcome::UnknownTypeKnownHost
            };
        }
    }

    if saw_cert_authority {
        KnownHostsOutcome::CaOnly
    } else {
        KnownHostsOutcome::Unknown
    }
}

/// Promotes known host-key algorithms (plus `rsa-sha2-*` when `ssh-rsa` is known)
/// ahead of other supported algorithms to prevent alternate-type downgrade.
pub fn order_server_host_key_algorithms(
    entries: &[KnownHostsEntry],
    host: &str,
    port: u16,
    supported: &[String],
    stored_key_types: &[String],
    is_host_key_alias: bool,
) -> Option<Vec<String>> {
    let mut known: HashSet<String> = stored_key_types.iter().cloned().collect();
    for entry in entries {
        if entry.marker == Some(KnownHostsMarker::Revoked) {
            continue;
        }
        let outcome = match_known_hosts(
            std::slice::from_ref(entry),
            &KnownHostsQuery {
                host: host.to_string(),
                port,
                key_type: entry.key_type.clone(),
                key_base64: entry.key_base64.clone(),
                is_host_key_alias,
            },
        );
        if outcome == KnownHostsOutcome::Match {
            known.insert(entry.key_type.clone());
        }
    }
    if known.is_empty() {
        return None;
    }

    let has_ssh_rsa = known.contains("ssh-rsa");
    let preferred: Vec<String> = supported
        .iter()
        .filter(|alg| known.contains(alg.as_str()) || (has_ssh_rsa && alg.starts_with("rsa-sha2-")))
        .cloned()
        .collect();
    if preferred.is_empty() {
        return None;
    }

    let preferred_set: HashSet<&str> = preferred.iter().map(String::as_str).collect();
    let mut ordered = preferred.clone();
    for alg in supported {
        if !preferred_set.contains(alg.as_str()) {
            ordered.push(alg.clone());
        }
    }
    Some(ordered)
}

fn keygen_remove_target(display_host: &str, port: u16) -> String {
    if port == 22 {
        display_host.to_string()
    } else {
        format!("'[{display_host}]:{port}'")
    }
}

fn changed_key_hint(host_key_store_file: Option<&str>) -> String {
    match host_key_store_file {
        Some(file) if !file.is_empty() => format!(
            "If you rebuilt or reprovisioned this machine, remove its entry from {file} and reconnect."
        ),
        _ => "If you rebuilt or reprovisioned this machine, remove the saved key and reconnect."
            .to_string(),
    }
}

fn rejection(display_host: &str, detail: &str) -> String {
    format!("Host key verification failed for {display_host}. {detail}")
}

/// Deterministic host-key trust decision matching `src/main/ssh/host-keys/ssh-host-key-decision.ts`.
pub fn decide_host_key(input: &HostKeyDecisionInput) -> HostKeyDecision {
    let strict = input.strict_host_key_checking.to_lowercase();
    let display_host = &input.display_host;
    let store_file = input.host_key_store_file.as_deref();

    if input.known_hosts_outcome == KnownHostsOutcome::Revoked {
        return HostKeyDecision {
            action: HostKeyAction::Reject,
            outcome: KnownHostsOutcome::Revoked,
            disagreeing_source: Some(DisagreeingSource::KnownHosts),
            reason: Some(rejection(display_host, "This host key has been revoked.")),
        };
    }

    if input.known_hosts_outcome == KnownHostsOutcome::Mismatch {
        return HostKeyDecision {
            action: HostKeyAction::Reject,
            outcome: KnownHostsOutcome::Mismatch,
            disagreeing_source: Some(DisagreeingSource::KnownHosts),
            reason: Some(rejection(
                display_host,
                &format!(
                    "The key does not match the entry in your known_hosts file. ssh and git will refuse this host too. Run: ssh-keygen -R {}",
                    keygen_remove_target(display_host, input.port)
                ),
            )),
        };
    }

    if input.known_hosts_outcome == KnownHostsOutcome::Match {
        return HostKeyDecision {
            action: HostKeyAction::Accept,
            outcome: KnownHostsOutcome::Match,
            disagreeing_source: None,
            reason: None,
        };
    }

    if input.store_outcome == StoreTrustOutcome::Mismatch {
        return HostKeyDecision {
            action: HostKeyAction::Reject,
            outcome: KnownHostsOutcome::Mismatch,
            disagreeing_source: Some(DisagreeingSource::TavroStore),
            reason: Some(rejection(
                display_host,
                &format!(
                    "The key changed since you last connected. {}",
                    changed_key_hint(store_file)
                ),
            )),
        };
    }

    if input.store_outcome == StoreTrustOutcome::Match {
        return HostKeyDecision {
            action: HostKeyAction::Accept,
            outcome: KnownHostsOutcome::Match,
            disagreeing_source: None,
            reason: None,
        };
    }

    if input.known_hosts_outcome == KnownHostsOutcome::UnknownTypeKnownHost
        || input.store_outcome == StoreTrustOutcome::UnknownTypeKnownHost
    {
        let from_known_hosts =
            input.known_hosts_outcome == KnownHostsOutcome::UnknownTypeKnownHost;
        let suffix = if from_known_hosts {
            format!(
                " ssh and git will refuse this host too. Run: ssh-keygen -R {}",
                keygen_remove_target(display_host, input.port)
            )
        } else {
            format!(" {}", changed_key_hint(store_file))
        };
        return HostKeyDecision {
            action: HostKeyAction::Reject,
            outcome: KnownHostsOutcome::UnknownTypeKnownHost,
            disagreeing_source: Some(if from_known_hosts {
                DisagreeingSource::KnownHosts
            } else {
                DisagreeingSource::TavroStore
            }),
            reason: Some(rejection(
                display_host,
                &format!(
                    "The host offered a key of a type we have not seen for it before, while a key of another type is already known. This can mean the host was rebuilt, or that something is impersonating it.{suffix}"
                ),
            )),
        };
    }

    let unknown_outcome = if input.known_hosts_outcome == KnownHostsOutcome::CaOnly {
        KnownHostsOutcome::CaOnly
    } else {
        KnownHostsOutcome::Unknown
    };

    if matches!(strict.as_str(), "true" | "yes" | "always") {
        return HostKeyDecision {
            action: HostKeyAction::Reject,
            outcome: unknown_outcome,
            disagreeing_source: None,
            reason: Some(rejection(
                display_host,
                "The host is not listed in your known_hosts file and StrictHostKeyChecking is enabled.",
            )),
        };
    }

    if input.policy == HostKeyPolicy::Ephemeral {
        return HostKeyDecision {
            action: HostKeyAction::Accept,
            outcome: unknown_outcome,
            disagreeing_source: None,
            reason: None,
        };
    }

    if input.site_config_suppressed {
        return HostKeyDecision {
            action: HostKeyAction::Reject,
            outcome: unknown_outcome,
            disagreeing_source: None,
            reason: Some(rejection(
                display_host,
                "The host is unknown and the system SSH configuration could not be read, so its host key policy cannot be checked.",
            )),
        };
    }

    if input.known_hosts_unreadable || matches!(strict.as_str(), "false" | "no" | "off") {
        return HostKeyDecision {
            action: HostKeyAction::Accept,
            outcome: unknown_outcome,
            disagreeing_source: None,
            reason: None,
        };
    }

    HostKeyDecision {
        action: HostKeyAction::AcceptAndRemember,
        outcome: unknown_outcome,
        disagreeing_source: None,
        reason: None,
    }
}

fn ct_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

/// Pure-Rust FIPS 180-4 SHA-1 used exclusively for OpenSSH `|1|salt|hash` known_hosts matching.
fn sha1(data: &[u8]) -> [u8; 20] {
    let mut h0: u32 = 0x6745_2301;
    let mut h1: u32 = 0xEFCD_AB89;
    let mut h2: u32 = 0x98BA_DCFE;
    let mut h3: u32 = 0x1032_5476;
    let mut h4: u32 = 0xC3D2_E1F0;

    let bit_len = (data.len() as u64).wrapping_mul(8);
    let mut padded = Vec::with_capacity(data.len() + 72);
    padded.extend_from_slice(data);
    padded.push(0x80);
    while (padded.len() % 64) != 56 {
        padded.push(0);
    }
    padded.extend_from_slice(&bit_len.to_be_bytes());

    for block in padded.as_chunks::<64>().0 {
        let mut w = [0u32; 80];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([
                block[i * 4],
                block[i * 4 + 1],
                block[i * 4 + 2],
                block[i * 4 + 3],
            ]);
        }
        for i in 16..80 {
            w[i] = (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1);
        }

        let (mut a, mut b, mut c, mut d, mut e) = (h0, h1, h2, h3, h4);
        for (i, &wi) in w.iter().enumerate() {
            let (f, k) = match i {
                0..=19 => ((b & c) | ((!b) & d), 0x5A82_7999u32),
                20..=39 => (b ^ c ^ d, 0x6ED9_EBA1u32),
                40..=59 => ((b & c) | (b & d) | (c & d), 0x8F1B_BCDCu32),
                _ => (b ^ c ^ d, 0xCA62_C1D6u32),
            };
            let temp = a
                .rotate_left(5)
                .wrapping_add(f)
                .wrapping_add(e)
                .wrapping_add(k)
                .wrapping_add(wi);
            e = d;
            d = c;
            c = b.rotate_left(30);
            b = a;
            a = temp;
        }

        h0 = h0.wrapping_add(a);
        h1 = h1.wrapping_add(b);
        h2 = h2.wrapping_add(c);
        h3 = h3.wrapping_add(d);
        h4 = h4.wrapping_add(e);
    }

    let mut out = [0u8; 20];
    out[0..4].copy_from_slice(&h0.to_be_bytes());
    out[4..8].copy_from_slice(&h1.to_be_bytes());
    out[8..12].copy_from_slice(&h2.to_be_bytes());
    out[12..16].copy_from_slice(&h3.to_be_bytes());
    out[16..20].copy_from_slice(&h4.to_be_bytes());
    out
}

/// RFC 2104 HMAC-SHA1 for OpenSSH hashed `known_hosts` entries.
fn hmac_sha1(key: &[u8], message: &[u8]) -> [u8; 20] {
    let mut key_block = [0u8; 64];
    if key.len() > 64 {
        let digest = sha1(key);
        key_block[..20].copy_from_slice(&digest);
    } else {
        key_block[..key.len()].copy_from_slice(key);
    }

    let mut ipad = Vec::with_capacity(64 + message.len());
    for b in key_block {
        ipad.push(b ^ 0x36);
    }
    ipad.extend_from_slice(message);
    let inner = sha1(&ipad);

    let mut opad = [0u8; 84];
    for i in 0..64 {
        opad[i] = key_block[i] ^ 0x5C;
    }
    opad[64..84].copy_from_slice(&inner);
    sha1(&opad)
}

#[cfg(test)]
mod tests {
    use super::*;

    const ED_A: &str = "AAAAC3NzaC1lZDI1NTE5AAAAIKqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq";
    const ED_B: &str = "AAAAC3NzaC1lZDI1NTE5AAAAILu7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7";
    const RSA_A: &str = "AAAAB3NzaC1yc2EAAABAzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzA==";

    #[test]
    fn canonical_base64_rejects_non_canonical_inputs() {
        assert_eq!(decode_canonical_base64(""), None);
        assert_eq!(decode_canonical_base64("YWJj"), Some(b"abc".to_vec()));
        // Non-zero trailing padding bits must be rejected.
        assert_eq!(decode_canonical_base64("YR=="), None);
        assert_eq!(decode_canonical_base64("YQ=="), Some(b"a".to_vec()));
    }

    #[test]
    fn parses_and_matches_hashed_revoked_and_wildcard_known_hosts() {
        let salt = [7u8; 20];
        let hash = hmac_sha1(&salt, b"[hashed.example]:2222");
        let hashed_host = format!("|1|{}|{}", encode_base64(&salt), encode_base64(&hash));

        let content = format!(
            "# comment\n\
             {hashed_host} ssh-ed25519 {ED_A}\n\
             @revoked revoked.example ssh-ed25519 {ED_A}\n\
             *.wild.example,!bad.wild.example ssh-ed25519 {ED_B}\n\
             @cert-authority ca.example ssh-ed25519 {ED_A}\n"
        );
        let entries = parse_known_hosts(&content).unwrap();
        assert_eq!(entries.len(), 4);

        assert_eq!(
            match_known_hosts(
                &entries,
                &KnownHostsQuery {
                    host: "hashed.example".into(),
                    port: 2222,
                    key_type: "ssh-ed25519".into(),
                    key_base64: ED_A.into(),
                    is_host_key_alias: false,
                }
            ),
            KnownHostsOutcome::Match
        );

        assert_eq!(
            match_known_hosts(
                &entries,
                &KnownHostsQuery {
                    host: "revoked.example".into(),
                    port: 22,
                    key_type: "ssh-ed25519".into(),
                    key_base64: ED_A.into(),
                    is_host_key_alias: false,
                }
            ),
            KnownHostsOutcome::Revoked
        );

        assert_eq!(
            match_known_hosts(
                &entries,
                &KnownHostsQuery {
                    host: "bad.wild.example".into(),
                    port: 22,
                    key_type: "ssh-ed25519".into(),
                    key_base64: ED_B.into(),
                    is_host_key_alias: false,
                }
            ),
            KnownHostsOutcome::Unknown
        );

        assert_eq!(
            match_known_hosts(
                &entries,
                &KnownHostsQuery {
                    host: "ca.example".into(),
                    port: 22,
                    key_type: "ssh-ed25519".into(),
                    key_base64: ED_B.into(),
                    is_host_key_alias: false,
                }
            ),
            KnownHostsOutcome::CaOnly
        );
    }

    #[test]
    fn promotes_rsa_sha2_aliases_when_ssh_rsa_is_known() {
        let entries = parse_known_hosts(&format!("example.com ssh-rsa {RSA_A}")).unwrap();
        let supported = vec![
            "ssh-ed25519".to_string(),
            "rsa-sha2-512".to_string(),
            "ssh-rsa".to_string(),
            "ecdsa-sha2-nistp256".to_string(),
        ];
        let ordered =
            order_server_host_key_algorithms(&entries, "example.com", 22, &supported, &[], false)
                .unwrap();
        assert_eq!(&ordered[..2], &["rsa-sha2-512", "ssh-rsa"]);
        assert_eq!(ordered[2], "ssh-ed25519");
    }

    #[test]
    fn computes_openssh_sha256_fingerprint_without_padding() {
        let key = decode_canonical_base64(ED_A).unwrap();
        let fp = host_key_fingerprint_of(&key);
        assert!(fp.starts_with("SHA256:"));
        assert!(!fp.ends_with('='));
        assert_eq!(read_host_key_type(&key).as_deref(), Some("ssh-ed25519"));
    }
}
