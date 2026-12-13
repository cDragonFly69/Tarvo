use regex::Regex;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::sync::OnceLock;
use unicode_normalization::UnicodeNormalization;

pub const CONTENT_HASH_MESSAGE_LIMIT: usize = 8;
pub const CHUNK_TARGET_CHARS: usize = 8000;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct SessionContentHash {
    pub hash: Option<String>,
    pub count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranscriptMessage {
    pub role: String,
    pub text: String,
    pub timestamp: Option<String>,
    #[serde(rename = "textTruncated", default)]
    pub text_truncated: bool,
}

pub fn fold_content_hash(
    previous: &SessionContentHash,
    messages: &[TranscriptMessage],
) -> SessionContentHash {
    let mut hash = previous.hash.clone();
    let mut count = previous.count;
    for message in messages {
        if count >= CONTENT_HASH_MESSAGE_LIMIT {
            break;
        }
        let mut hasher = Sha256::new();
        if let Some(prev) = &hash {
            hasher.update(prev.as_bytes());
        }
        hasher.update(b"\0");
        hasher.update(message.role.as_bytes());
        hasher.update(b"\0");
        hasher.update(message.text.as_bytes());
        let digest = hasher.finalize();
        hash = Some(bytes_to_hex(&digest));
        count += 1;
    }
    SessionContentHash { hash, count }
}

fn bytes_to_hex(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        use std::fmt::Write;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

fn raw_token_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"[A-Za-z0-9_./-]+").expect("valid raw token regex"))
}

fn interesting_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"[_./-]|[a-z0-9][A-Z]|^[A-Z]{2,}[0-9_]*$").expect("valid interesting regex")
    })
}

fn split_camel_pieces(piece: &str) -> Vec<&str> {
    // Matches /[A-Z]+(?![a-z])|[A-Z][a-z0-9]*|[a-z0-9]+/g
    let bytes = piece.as_bytes();
    let len = bytes.len();
    let mut i = 0;
    let mut out = Vec::new();
    while i < len {
        let b = bytes[i];
        if b.is_ascii_uppercase() {
            let start = i;
            let mut j = i + 1;
            while j < len && bytes[j].is_ascii_uppercase() {
                j += 1;
            }
            if j > start + 1 {
                if j < len && bytes[j].is_ascii_lowercase() {
                    // Uppercase run followed by lowercase: take all but last uppercase char.
                    out.push(&piece[start..j - 1]);
                    i = j - 1;
                } else {
                    // Uppercase acronym not followed by lowercase.
                    out.push(&piece[start..j]);
                    i = j;
                }
            } else {
                // Single uppercase followed by [a-z0-9]*
                let mut k = start + 1;
                while k < len && (bytes[k].is_ascii_lowercase() || bytes[k].is_ascii_digit()) {
                    k += 1;
                }
                out.push(&piece[start..k]);
                i = k;
            }
        } else if b.is_ascii_lowercase() || b.is_ascii_digit() {
            let start = i;
            let mut j = i + 1;
            while j < len && (bytes[j].is_ascii_lowercase() || bytes[j].is_ascii_digit()) {
                j += 1;
            }
            out.push(&piece[start..j]);
            i = j;
        } else {
            i += 1;
        }
    }
    out
}

pub fn identifier_shadow_terms(text: &str, limit: usize) -> Vec<String> {
    const MIN_TOKEN: usize = 3;
    const MAX_TOKEN: usize = 120;
    const MIN_PIECE: usize = 2;

    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for m in raw_token_re().find_iter(text) {
        let token = m.as_str();
        if token.len() < MIN_TOKEN || token.len() > MAX_TOKEN || !interesting_re().is_match(token) {
            continue;
        }
        let mut parts: Vec<&str> = Vec::new();
        for piece in token.split(['_', '.', '/', '-']) {
            if piece.is_empty() {
                continue;
            }
            parts.push(piece);
            let has_lower = piece.bytes().any(|b| b.is_ascii_lowercase());
            let has_upper = piece.bytes().any(|b| b.is_ascii_uppercase());
            if has_lower && has_upper {
                parts.extend(split_camel_pieces(piece));
            }
        }
        for part in parts {
            let lowered = part.to_ascii_lowercase();
            if lowered.len() < MIN_PIECE || !seen.insert(lowered.clone()) {
                continue;
            }
            out.push(lowered);
            if out.len() >= limit {
                return out;
            }
        }
    }
    out
}

pub fn identifier_shadow_text(text: &str) -> String {
    identifier_shadow_terms(text, 4000).join(" ")
}

fn is_folded_diacritic(c: char) -> bool {
    matches!(
        c as u32,
        0x0300..=0x0304
            | 0x0306..=0x030c
            | 0x030f
            | 0x0311
            | 0x031b
            | 0x0323..=0x0328
            | 0x032d..=0x032e
            | 0x0330..=0x0331
    )
}

fn is_private_use(c: char) -> bool {
    matches!(c as u32, 0xE000..=0xF8FF | 0xF0000..=0xFFFFD | 0x100000..=0x10FFFD)
}

fn is_token_boundary(c: char) -> bool {
    if c.is_alphabetic()
        || c.is_numeric()
        || is_private_use(c)
        || matches!(c, '_' | '.' | '-' | '/' | '+')
    {
        return false;
    }
    !is_folded_diacritic(c)
}

/// Chunk text at 8000 UTF-16 code units, matching TS `textChunks` token-boundary splitting.
pub fn chunk_message_text(text: &str) -> Vec<String> {
    let utf16_len: usize = text.chars().map(char::len_utf16).sum();
    if utf16_len <= CHUNK_TARGET_CHARS {
        return vec![text.to_string()];
    }

    // Build mapping from char index -> (byte_offset, utf16_offset, char)
    let mut chars_info: Vec<(usize, usize, char)> = Vec::with_capacity(text.len());
    let mut u16_pos = 0usize;
    for (byte_pos, ch) in text.char_indices() {
        chars_info.push((byte_pos, u16_pos, ch));
        u16_pos += ch.len_utf16();
    }

    let mut out = Vec::new();
    let mut start_idx = 0usize;
    let total_chars = chars_info.len();

    while start_idx < total_chars {
        let start_u16 = chars_info[start_idx].1;
        let target_u16 = start_u16 + CHUNK_TARGET_CHARS;

        // Find end_idx where utf16 offset reaches or exceeds target_u16.
        let mut end_idx = start_idx;
        while end_idx < total_chars {
            let next_u16 = chars_info[end_idx].1 + chars_info[end_idx].2.len_utf16();
            if next_u16 > target_u16 {
                break;
            }
            end_idx += 1;
        }
        if end_idx == start_idx {
            // Single surrogate pair exceeding target: advance at least one char.
            end_idx += 1;
        }

        if end_idx < total_chars {
            let floor_u16 = start_u16 + CHUNK_TARGET_CHARS / 2;
            let mut split_idx: Option<usize> = None;
            let mut probe = end_idx;
            while probe > start_idx {
                probe -= 1;
                let (_, pos_u16, ch) = chars_info[probe];
                if pos_u16 < floor_u16 {
                    break;
                }
                if is_token_boundary(ch) {
                    split_idx = Some(probe + 1);
                    break;
                }
            }
            if let Some(split) = split_idx
                && split > start_idx
            {
                end_idx = split;
            }
        }

        let start_byte = chars_info[start_idx].0;
        let end_byte = if end_idx < total_chars {
            chars_info[end_idx].0
        } else {
            text.len()
        };
        out.push(text[start_byte..end_byte].to_string());
        start_idx = end_idx;
    }

    out
}

pub fn search_message_rows(messages: &[TranscriptMessage]) -> Vec<TranscriptMessage> {
    let mut out = Vec::new();
    for message in messages {
        if message.role == "tool" {
            continue;
        }
        for chunk in chunk_message_text(&message.text) {
            out.push(TranscriptMessage {
                role: message.role.clone(),
                text: chunk,
                timestamp: message.timestamp.clone(),
                text_truncated: message.text_truncated,
            });
        }
    }
    out
}

fn is_windows_absolute_path_like(value: &str) -> bool {
    let bytes = value.as_bytes();
    (bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && (bytes[2] == b'\\' || bytes[2] == b'/'))
        || value.starts_with("\\\\")
        || value.starts_with("//")
}

fn collapse_slashes(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    let mut prev_slash = false;
    for ch in value.chars() {
        if ch == '/' {
            if !prev_slash {
                out.push('/');
                prev_slash = true;
            }
        } else {
            out.push(ch);
            prev_slash = false;
        }
    }
    out
}

fn normalize_separators(value: &str) -> String {
    let replaced = if value.contains('\\') {
        value.replace('\\', "/")
    } else {
        value.to_string()
    };
    let collapsed = collapse_slashes(&replaced);
    if value.starts_with("\\\\") || value.starts_with("//") {
        format!("//{}", collapsed.trim_start_matches('/'))
    } else {
        collapsed
    }
}

fn trim_trailing_slash(value: &str) -> String {
    if value == "/" || value == "//" {
        return value.to_string();
    }
    let bytes = value.as_bytes();
    if bytes.len() == 3 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' && bytes[2] == b'/' {
        return value.to_string();
    }
    let trimmed = value.trim_end_matches('/');
    if trimmed.is_empty() {
        "/".to_string()
    } else if trimmed.len() == 2 && trimmed.as_bytes()[1] == b':' {
        format!("{trimmed}/")
    } else {
        trimmed.to_string()
    }
}

/// Port of `normalizeRuntimePathForComparison` for `sessions.cwd_key`.
pub fn cwd_key(cwd: Option<&str>) -> Option<String> {
    let raw = cwd?;
    if raw.is_empty() {
        return None;
    }
    let value: String = raw.nfc().collect();
    let is_windows = is_windows_absolute_path_like(&value);
    let normalized = trim_trailing_slash(&if is_windows {
        normalize_separators(&value)
    } else {
        collapse_slashes(&value)
    });

    // Check WSL UNC: ^//(?:wsl\.localhost|wsl\$)/([^/]+)(/.*)?$
    if let Some(rest) = normalized.strip_prefix("//") {
        let lower_rest = rest.to_ascii_lowercase();
        let after_host = if lower_rest.starts_with("wsl.localhost/") {
            Some(&rest["wsl.localhost/".len()..])
        } else if lower_rest.starts_with("wsl$/") {
            Some(&rest["wsl$/".len()..])
        } else {
            None
        };
        if let Some(after) = after_host
            && !after.is_empty()
        {
            if let Some(slash) = after.find('/') {
                let distro = &after[..slash];
                let tail = &after[slash..];
                return Some(format!("//wsl/{}{}", distro.to_lowercase(), tail));
            }
            return Some(format!("//wsl/{}", after.to_lowercase()));
        }
    }

    Some(if is_windows {
        normalized.to_lowercase()
    } else {
        normalized
    })
}
